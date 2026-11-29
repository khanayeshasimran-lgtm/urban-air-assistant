// Browser-side location handling. Location is only requested when the user clicks, coordinates are
// rounded to ~1 km before being sent, and nothing is stored in the browser.

const EARTH_KM = 6371;
export const MIN_MOVE_KM = 1.5;
export const MIN_INTERVAL_MS = 30 * 60 * 1000;
const LOOKUP_TIMEOUT_MS = 10_000;

const round2 = (n) => Math.round(n * 100) / 100;
const rad = (d) => (d * Math.PI) / 180;

export function distanceKm(a, b) {
  const dLat = rad(b.lat - a.lat);
  const dLon = rad(b.lon - a.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_KM * Math.asin(Math.sqrt(h));
}

/** Refresh when we have nothing yet, the user moved far enough, or the data is stale. */
export function shouldRefetch(last, pos, now) {
  if (!last) return true;
  return distanceKm(last, pos) >= MIN_MOVE_KM || now - last.at >= MIN_INTERVAL_MS;
}

export function initLocation({ button, follow, status, onAir, fetchImpl = fetch, geo = navigator.geolocation }) {
  let last = null;
  let watchId = null;
  let busy = false;
  const say = (text) => {
    status.textContent = text;
  };

  if (!geo || !window.isSecureContext) {
    button.disabled = true;
    follow.disabled = true;
    say('Location needs a secure (https) connection or localhost, and a browser that supports it. Enter your city and AQI instead.');
    return;
  }

  async function lookup(coords) {
    if (busy) return;
    busy = true;
    say('Checking air quality near you…');
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), LOOKUP_TIMEOUT_MS);
    try {
      const res = await fetchImpl(`/api/air?lat=${coords.lat}&lon=${coords.lon}`, { signal: ctrl.signal });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(res.status === 429 ? 'Too many lookups. Wait a minute and try again.' : data.error ?? 'Could not get air quality for your location.');
      last = { ...coords, at: Date.now() };
      onAir(data);
      say(follow.checked ? 'Following your location. Updates when you move about 1.5 km or every 30 minutes.' : 'Updated for your current location.');
    } catch (err) {
      say(err.name === 'AbortError' ? 'The lookup took too long. Try again, or enter the AQI yourself.' : err.message);
    } finally {
      clearTimeout(timer);
      busy = false;
      button.disabled = false;
    }
  }

  const toCoords = (pos) => ({ lat: round2(pos.coords.latitude), lon: round2(pos.coords.longitude) });

  function stopFollow() {
    if (watchId !== null) geo.clearWatch(watchId);
    watchId = null;
  }

  function onGeoError(err) {
    button.disabled = false;
    if (err.code === 1) {
      stopFollow();
      follow.checked = false;
      say('Location access is blocked. Allow it in your browser settings, or enter your city and today’s AQI instead.');
    } else if (err.code === 2) {
      say('Your device could not work out where you are. Enter your city and AQI instead.');
    } else {
      say('Finding your location took too long. Try again.');
    }
  }

  button.addEventListener('click', () => {
    button.disabled = true;
    say('Finding your location…');
    geo.getCurrentPosition((pos) => lookup(toCoords(pos)), onGeoError, { enableHighAccuracy: false, timeout: 10_000, maximumAge: 300_000 });
  });

  follow.addEventListener('change', () => {
    stopFollow();
    if (!follow.checked) {
      say('Stopped following your location.');
      return;
    }
    say('Waiting for your location…');
    watchId = geo.watchPosition(
      (pos) => {
        const c = toCoords(pos);
        if (shouldRefetch(last, c, Date.now())) lookup(c);
      },
      onGeoError,
      { enableHighAccuracy: false, maximumAge: 60_000, timeout: 30_000 },
    );
  });

  window.addEventListener('pagehide', stopFollow);
}
