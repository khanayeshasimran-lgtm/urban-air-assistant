import { z } from 'zod';
import { findWindows } from './shared/forecast.js';
import { PLACE } from './schema.js';

// Server-side proxy to Open-Meteo (air quality, CAMS model) and OpenStreetMap Nominatim (place name).
// Keeping this on the server means the browser never talks to third parties, the CSP stays
// `connect-src 'self'`, and coordinates are rounded (~1 km) before leaving this process.

const AIR_URL = 'https://air-quality-api.open-meteo.com/v1/air-quality';
const GEO_URL = 'https://nominatim.openstreetmap.org/reverse';

export class AirError extends Error {
  constructor(message) {
    super(message);
    this.name = 'AirError';
  }
}

const numberString = (min, max) =>
  z.string().regex(/^-?\d{1,3}(\.\d{1,8})?$/).transform(Number).pipe(z.number().min(min).max(max));

export const coordsSchema = z.strictObject({ lat: numberString(-90, 90), lon: numberString(-180, 180) });

const upstreamSchema = z.object({
  current: z.object({ time: z.string().optional(), us_aqi: z.number().nullable(), pm2_5: z.number().nullable().optional() }),
  hourly: z.object({ time: z.array(z.string()), us_aqi: z.array(z.number().nullable()) }),
});

const round2 = (n) => Math.round(n * 100) / 100;
const clampAqi = (n) => Math.min(500, Math.max(0, Math.round(n)));
const str = (v) => (typeof v === 'string' ? v : '');

export function createAirService({ fetchImpl = fetch, userAgent = 'urban-air-assistant/1.0', timeoutMs = 6000, ttlMs = 10 * 60_000, maxEntries = 500, now = Date.now } = {}) {
  const cache = new Map();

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
    url.searchParams.set('forecast_days', '1');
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
      let label = [locality, str(a.state)].filter(Boolean).join(', ');
      if (label.length > 60) label = locality;
      label = label.slice(0, 60).trim();
      return PLACE.test(label) ? label : ''; // drop anything that would not pass our own input rules
    } catch {
      return ''; // a missing place name is never fatal
    }
  }

  return async function getAir({ lat, lon }) {
    const la = round2(lat);
    const lo = round2(lon);
    const key = `${la},${lo}`;
    const hit = cache.get(key);
    if (hit && now() - hit.at < ttlMs) return hit.data;

    const [air, place] = await Promise.all([fetchAir(la, lo), lookupPlace(la, lo)]);
    const hourly = [];
    air.hourly.time.forEach((t, i) => {
      const m = /T(\d{2}):/.exec(t);
      const v = air.hourly.us_aqi[i];
      if (m && typeof v === 'number') hourly.push({ hour: Number(m[1]), aqi: clampAqi(v) });
    });
    const updated = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(air.current.time ?? '') ? air.current.time : '';
    const data = {
      place,
      aqi: clampAqi(air.current.us_aqi),
      pm25: typeof air.current.pm2_5 === 'number' ? Math.round(air.current.pm2_5 * 10) / 10 : null,
      hourly,
      airWindow: findWindows(hourly),
      updated,
      source: 'Open-Meteo (CAMS model)',
    };
    cache.set(key, { at: now(), data });
    if (cache.size > maxEntries) cache.delete(cache.keys().next().value);
    return data;
  };
}
