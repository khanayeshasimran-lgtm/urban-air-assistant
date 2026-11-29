// Browser-side location handling. Location is only requested when the user clicks, coordinates are
// rounded to ~1 km before being sent, and nothing is stored in the browser.
//
// Two ways in, so nobody is stuck:
//   1. "Use my location": GPS or network position via the Geolocation API.
//   2. "Find": type a place name and pick it from the results (works without any permission).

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

/** Plain-language explanation for a Geolocation error code, always ending with a way forward. */
export function describeGeoError(code) {
  switch (code) {
    case 1:
      return 'Location access is blocked for this site. Allow it in your browser’s site settings, or type your city below and press Find.';
    case 2:
      return 'Your device could not work out where you are. On a Mac, check System Settings, Privacy & Security, Location Services for your browser. Or type your city below and press Find.';
    case 3:
      return 'Finding your location took too long. Try again, or type your city below and press Find.';
    default:
      return 'Could not get your location. Type your city below and press Find.';
  }
}

export function initLocation({
  button,
  follow,
  status,
  onAir,
  search,
  fetchImpl = fetch,
  geo = globalThis.navigator?.geolocation,
  secure = globalThis.isSecureContext,
}) {
  const gpsAvailable = Boolean(geo) && Boolean(secure);
  let last = null;
  let watchId = null;
  let busy = false;

  const say = (text) => {
    status.textContent = text;
  };

  // Single source of truth for "something is in flight", so no button can get stuck disabled.
  function setBusy(value) {
    busy = value;
    button.disabled = value || !gpsAvailable;
    if (search) search.button.disabled = value;
  }

  async function getJson(url, fallbackMessage) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), LOOKUP_TIMEOUT_MS);
    try {
      const res = await fetchImpl(url, { signal: ctrl.signal });
      const data = await res.json().catch(() => ({}));
      if (!res.ok)
        throw new Error(
          res.status === 429 ? 'Too many lookups. Wait a minute and try again.' : (data.details?.[0] ?? data.error ?? fallbackMessage),
        );
      return data;
    } catch (err) {
      throw err.name === 'AbortError' ? new Error('The lookup took too long. Try again, or enter the AQI yourself.') : err;
    } finally {
      clearTimeout(timer);
    }
  }

  /** Caller must have called setBusy(true). Always releases it. */
  async function lookup(coords, label = '') {
    say('Checking air quality…');
    try {
      const data = await getJson(`/api/air?lat=${coords.lat}&lon=${coords.lon}`, 'Could not get air quality for that location.');
      last = { lat: coords.lat, lon: coords.lon, at: Date.now() };
      onAir({ ...data, place: label || data.place });
      say(
        follow?.checked
          ? 'Following your location. Updates when you move about 1.5 km or every 30 minutes.'
          : 'Updated. You can still adjust any answer.',
      );
    } catch (err) {
      say(err.message);
    } finally {
      setBusy(false);
    }
  }

  const toCoords = (pos) => ({ lat: round2(pos.coords.latitude), lon: round2(pos.coords.longitude) });

  function stopFollow() {
    if (watchId !== null) geo?.clearWatch(watchId);
    watchId = null;
  }

  function onGeoError(err) {
    if (err.code === 1) {
      stopFollow();
      if (follow) follow.checked = false;
    }
    say(describeGeoError(err.code));
  }

  setBusy(false);
  if (!gpsAvailable) {
    if (follow) follow.disabled = true;
    say(
      geo
        ? 'Your location needs a secure (https) connection or localhost. Type your city below and press Find instead.'
        : 'This browser cannot share your location. Type your city below and press Find instead.',
    );
  } else {
    button.addEventListener('click', () => {
      if (busy) return;
      setBusy(true);
      say('Finding your location…');
      geo.getCurrentPosition(
        (pos) => lookup(toCoords(pos)),
        (err) => {
          onGeoError(err);
          setBusy(false);
        },
        { enableHighAccuracy: false, timeout: 10_000, maximumAge: 300_000 },
      );
    });

    follow?.addEventListener('change', () => {
      stopFollow();
      if (!follow.checked) {
        say('Stopped following your location.');
        return;
      }
      say('Waiting for your location…');
      watchId = geo.watchPosition(
        (pos) => {
          const c = toCoords(pos);
          if (busy || !shouldRefetch(last, c, Date.now())) return;
          setBusy(true);
          lookup(c);
        },
        onGeoError,
        { enableHighAccuracy: false, maximumAge: 60_000, timeout: 30_000 },
      );
    });

    window.addEventListener('pagehide', stopFollow);
  }

  if (!search) return;
  const { input, button: searchButton, list } = search;

  function choose(place) {
    if (busy) return;
    list.replaceChildren();
    if (follow?.checked) {
      follow.checked = false; // a manual choice wins over live tracking
      stopFollow();
    }
    setBusy(true);
    return lookup({ lat: place.lat, lon: place.lon }, place.label);
  }

  async function runSearch() {
    const q = input.value.trim();
    if (busy) return;
    list.replaceChildren();
    if (q.length < 2) {
      say('Type at least two letters of your city, then press Find.');
      return;
    }
    setBusy(true);
    say('Searching…');
    let results;
    try {
      ({ results } = await getJson(`/api/places?q=${encodeURIComponent(q)}`, 'Place search is unavailable. Enter today’s AQI yourself.'));
    } catch (err) {
      say(err.message);
      setBusy(false);
      return;
    }
    if (!results?.length) {
      say(`No place found for “${q}”. Check the spelling, try a larger nearby city, or enter the AQI yourself.`);
      setBusy(false);
      return;
    }
    if (results.length === 1) {
      setBusy(false); // choose() takes the busy flag itself
      return choose(results[0]);
    }
    say(`${results.length} places match. Choose yours.`);
    for (const place of results) {
      const li = document.createElement('li');
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'secondary';
      b.textContent = place.label;
      b.addEventListener('click', () => choose(place));
      li.append(b);
      list.append(li);
    }
    setBusy(false);
    list.querySelector('button')?.focus();
  }

  searchButton.addEventListener('click', runSearch);
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      runSearch();
    }
  });
}
