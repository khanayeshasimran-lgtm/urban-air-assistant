import { z } from 'zod';
import { findWindows } from './shared/forecast.js';
import { PLACE, placeQuerySchema } from './schema.js';

// Server-side proxy to Open-Meteo (air quality, CAMS model) and OpenStreetMap Nominatim (place name).
// Keeping this on the server means the browser never talks to third parties, the CSP stays
// `connect-src 'self'`, and coordinates are rounded (~1 km) before leaving this process.

const AIR_URL = 'https://air-quality-api.open-meteo.com/v1/air-quality';
const GEO_URL = 'https://nominatim.openstreetmap.org/reverse';
const SEARCH_URL = 'https://geocoding-api.open-meteo.com/v1/search';

export class AirError extends Error {
  constructor(message) {
    super(message);
    this.name = 'AirError';
  }
}

const numberString = (min, max) =>
  z
    .string()
    .regex(/^-?\d{1,3}(\.\d{1,8})?$/)
    .transform(Number)
    .pipe(z.number().min(min).max(max));

export { placeQuerySchema };
export const coordsSchema = z.strictObject({ lat: numberString(-90, 90), lon: numberString(-180, 180) });

const upstreamSchema = z.object({
  current: z.object({ time: z.string().optional(), us_aqi: z.number().nullable(), pm2_5: z.number().nullable().optional() }),
  hourly: z.object({ time: z.array(z.string()), us_aqi: z.array(z.number().nullable()) }),
});

const SEARCH_TTL_MS = 60 * 60_000;
const searchSchema = z.object({
  results: z
    .array(
      z.object({
        name: z.string(),
        admin1: z.string().optional(),
        country: z.string().optional(),
        latitude: z.number().min(-90).max(90),
        longitude: z.number().min(-180).max(180),
      }),
    )
    .optional(),
});

const MAX_LABEL_CHARS = 60;

const round2 = (n) => Math.round(n * 100) / 100;
const clampAqi = (n) => Math.min(500, Math.max(0, Math.round(n)));
const str = (v) => (typeof v === 'string' ? v : '');

/**
 * Joins name parts into a short place label. Uses the `shorter` parts when the full label is too long, and
 * returns '' for anything that would not pass our own input rules.
 */
function toLabel(parts, shorter) {
  let label = parts.filter(Boolean).join(', ');
  if (label.length > MAX_LABEL_CHARS) label = shorter.filter(Boolean).join(', ');
  label = label.slice(0, MAX_LABEL_CHARS).trim();
  return PLACE.test(label) ? label : '';
}

/** In-memory cache whose entries expire after `ttlMs` and whose size is bounded (oldest entry goes first). */
function createTtlCache({ ttlMs, maxEntries, now }) {
  const entries = new Map();
  return {
    get(key) {
      const hit = entries.get(key);
      return hit && now() - hit.at < ttlMs ? hit.data : undefined;
    },
    set(key, data) {
      entries.set(key, { at: now(), data });
      if (entries.size > maxEntries) entries.delete(entries.keys().next().value);
    },
  };
}

export function createAirService({
  fetchImpl = fetch,
  userAgent = 'urban-air-assistant/1.1',
  timeoutMs = 6000,
  ttlMs = 10 * 60_000,
  maxEntries = 500,
  now = Date.now,
} = {}) {
  const cache = createTtlCache({ ttlMs, maxEntries, now });
  const searches = createTtlCache({ ttlMs: SEARCH_TTL_MS, maxEntries, now });
  const inflight = new Map(); // identical concurrent lookups share one upstream call

  async function getJson(url, headers = {}) {
    const res = await fetchImpl(url, { headers: { Accept: 'application/json', ...headers }, signal: AbortSignal.timeout(timeoutMs) });
    if (!res.ok) throw new AirError(`Upstream HTTP ${res.status}`);
    return res.json();
  }

  async function fetchAir(lat, lon) {
    const url = new URL(AIR_URL);
    url.searchParams.set('latitude', String(lat));
    url.searchParams.set('longitude', String(lon));
    url.searchParams.set('current', 'us_aqi,pm2_5');
    url.searchParams.set('hourly', 'us_aqi');
    url.searchParams.set('forecast_days', '2'); // tomorrow is the fallback when little of today is left
    url.searchParams.set('timezone', 'auto');
    let json;
    try {
      json = await getJson(url);
    } catch (err) {
      throw err instanceof AirError ? err : new AirError('Air quality service unreachable');
    }
    const parsed = upstreamSchema.safeParse(json);
    if (!parsed.success || parsed.data.current.us_aqi === null) throw new AirError('No air quality data for this location');
    return parsed.data;
  }

  async function lookupPlace(lat, lon) {
    try {
      const url = new URL(GEO_URL);
      url.searchParams.set('format', 'jsonv2');
      url.searchParams.set('lat', String(lat));
      url.searchParams.set('lon', String(lon));
      url.searchParams.set('zoom', '10');
      url.searchParams.set('accept-language', 'en');
      const a = (await getJson(url, { 'User-Agent': userAgent }))?.address ?? {};
      const locality = str(a.city) || str(a.town) || str(a.village) || str(a.suburb) || str(a.county) || str(a.state_district);
      return toLabel([locality, str(a.state)], [locality]);
    } catch {
      return ''; // a missing place name is never fatal
    }
  }

  /** Forward geocoding for people who cannot or would rather not share their GPS position. */
  async function searchPlaces({ q }) {
    const key = q.toLowerCase();
    const cached = searches.get(key);
    if (cached) return cached;
    const url = new URL(SEARCH_URL);
    url.searchParams.set('name', q);
    url.searchParams.set('count', '5');
    url.searchParams.set('language', 'en');
    url.searchParams.set('format', 'json');
    let json;
    try {
      json = await getJson(url);
    } catch (err) {
      throw err instanceof AirError ? err : new AirError('Place search unreachable');
    }
    const parsed = searchSchema.safeParse(json);
    if (!parsed.success) throw new AirError('Unexpected place search response');
    const results = [];
    for (const r of parsed.data.results ?? []) {
      const label = toLabel([r.name, r.admin1, r.country], [r.name, r.admin1]);
      if (!label || results.some((x) => x.label === label)) continue;
      results.push({ label, lat: round2(r.latitude), lon: round2(r.longitude) });
    }
    const data = { results };
    searches.set(key, data);
    return data;
  }

  async function getAir({ lat, lon }) {
    const la = round2(lat);
    const lo = round2(lon);
    const key = `${la},${lo}`;
    const cached = cache.get(key);
    if (cached) return cached;
    if (inflight.has(key)) return inflight.get(key);
    const pending = load(la, lo, key).finally(() => inflight.delete(key));
    inflight.set(key, pending);
    return pending;
  }

  async function load(la, lo, key) {
    const [air, place] = await Promise.all([fetchAir(la, lo), lookupPlace(la, lo)]);

    // Hours are in the location's own timezone (timezone=auto), so "now" is the upstream's own clock.
    const valid = /^(\d{4}-\d{2}-\d{2})T(\d{2}):\d{2}$/.exec(air.current.time ?? '');
    const today = valid?.[1] ?? (air.hourly.time[0] ?? '').slice(0, 10);
    const nowHour = valid ? Number(valid[2]) : null;
    const byDay = { today: [], later: [] };
    air.hourly.time.forEach((t, i) => {
      const m = /^(\d{4}-\d{2}-\d{2})T(\d{2}):/.exec(t);
      const v = air.hourly.us_aqi[i];
      if (!m || typeof v !== 'number') return;
      (m[1] === today ? byDay.today : byDay.later).push({ hour: Number(m[2]), aqi: clampAqi(v), date: m[1] });
    });
    const hourly = byDay.today.map(({ hour, aqi }) => ({ hour, aqi }));

    // Prefer the cleanest and worst windows still ahead of the person. Once the waking day is nearly
    // over, give tomorrow's instead of recommending hours that have already passed.
    let airWindow = findWindows(hourly, 2, nowHour ?? 0);
    if (airWindow) airWindow = { ...airWindow, day: 'today' };
    else {
      const tomorrow = byDay.later.filter((h) => h.date === byDay.later[0]?.date).map(({ hour, aqi }) => ({ hour, aqi }));
      const next = findWindows(tomorrow);
      if (next) airWindow = { ...next, day: 'tomorrow' };
    }
    const data = {
      place,
      aqi: clampAqi(air.current.us_aqi),
      pm25: typeof air.current.pm2_5 === 'number' ? Math.round(air.current.pm2_5 * 10) / 10 : null,
      hourly,
      airWindow,
      updated: valid ? air.current.time : '',
      source: 'Open-Meteo (CAMS model)',
    };
    cache.set(key, data);
    return data;
  }

  getAir.searchPlaces = searchPlaces;
  return getAir;
}
