import { test } from 'node:test';
import assert from 'node:assert/strict';
import { distanceKm, shouldRefetch, MIN_INTERVAL_MS } from '../public/location.js';

test('distanceKm is accurate for known city pairs', () => {
  const delhi = { lat: 28.61, lon: 77.21 };
  const mumbai = { lat: 19.08, lon: 72.88 };
  const d = distanceKm(delhi, mumbai);
  assert.ok(d > 1130 && d < 1170, String(d));
  assert.equal(distanceKm(delhi, delhi), 0);
});

test('refetch on first fix, after moving, or when stale; not otherwise', () => {
  const here = { lat: 28.61, lon: 77.21 };
  const last = { ...here, at: 1_000_000 };
  assert.equal(shouldRefetch(null, here, 0), true);
  assert.equal(shouldRefetch(last, { lat: 28.612, lon: 77.212 }, 1_000_000 + 60_000), false);
  assert.equal(shouldRefetch(last, { lat: 28.65, lon: 77.21 }, 1_000_000 + 60_000), true);
  assert.equal(shouldRefetch(last, here, 1_000_000 + MIN_INTERVAL_MS), true);
});

// ---- initLocation behaviour, driven through a tiny fake DOM ----
import { describeGeoError, initLocation } from '../public/location.js';

function fakeEl(extra = {}) {
  const handlers = {};
  return {
    disabled: false,
    checked: false,
    value: '',
    textContent: '',
    children: [],
    addEventListener: (type, fn) => (handlers[type] ??= []).push(fn),
    fire: (type, ev = {}) => Promise.all((handlers[type] ?? []).map((fn) => fn(ev))),
    replaceChildren(...c) {
      this.children = c;
    },
    append(...c) {
      this.children.push(...c);
    },
    querySelector() {
      return this.children[0]?.children?.[0];
    },
    focus() {
      this.focused = true;
    },
    ...extra,
  };
}

const airReply = { place: 'Hyderabad, Telangana', aqi: 151, hourly: [], airWindow: null };
const ok = (body) => ({ ok: true, status: 200, json: async () => body });
const fail = (status, body = {}) => ({ ok: false, status, json: async () => body });

function setup({ geo, secure = true, routes = {} } = {}) {
  globalThis.document = { createElement: () => fakeEl({ type: '', className: '' }) };
  globalThis.window = { addEventListener() {} };
  const urls = [];
  const fetchImpl = async (url) => {
    urls.push(url);
    const key = Object.keys(routes).find((k) => url.startsWith(k));
    if (!key) throw new Error(`unexpected ${url}`);
    const r = routes[key];
    return typeof r === 'function' ? r(url) : r;
  };
  const ui = { button: fakeEl(), follow: fakeEl(), status: fakeEl(), search: { input: fakeEl(), button: fakeEl(), list: fakeEl() } };
  const got = [];
  initLocation({ ...ui, onAir: (d) => got.push(d), fetchImpl, geo, secure });
  return { ...ui, got, urls };
}

const position = (lat, lon) => ({ coords: { latitude: lat, longitude: lon } });

test('geo error messages always offer the city search as a way forward', () => {
  for (const code of [1, 2, 3, 99]) assert.match(describeGeoError(code), /Find/);
  assert.match(describeGeoError(2), /System Settings/);
});

test('without GPS (insecure page) the locate button is off but city search still works', async () => {
  const ui = setup({
    geo: {},
    secure: false,
    routes: { '/api/places': ok({ results: [{ label: 'Hyderabad, Telangana', lat: 17.38, lon: 78.47 }] }), '/api/air': ok(airReply) },
  });
  assert.equal(ui.button.disabled, true);
  assert.equal(ui.follow.disabled, true);
  assert.match(ui.status.textContent, /Find/);
  assert.equal(ui.search.button.disabled, false);
  ui.search.input.value = 'Hyderabad';
  await ui.search.button.fire('click');
  assert.equal(ui.got.length, 1);
  assert.equal(ui.got[0].place, 'Hyderabad, Telangana');
  assert.ok(ui.urls.some((u) => u.includes('lat=17.38&lon=78.47')));
});

test('use my location sends rounded coordinates and re-enables the buttons afterwards', async () => {
  const geo = { getCurrentPosition: (ok2) => ok2(position(17.384056, 78.456362)), watchPosition() {}, clearWatch() {} };
  const ui = setup({ geo, routes: { '/api/air': ok(airReply) } });
  await ui.button.fire('click');
  await new Promise((r) => setTimeout(r, 0));
  assert.deepEqual(ui.urls, ['/api/air?lat=17.38&lon=78.46']);
  assert.equal(ui.got[0].aqi, 151);
  assert.equal(ui.button.disabled, false);
  assert.equal(ui.search.button.disabled, false);
});

test('REGRESSION: a failed or ignored lookup never leaves the button disabled', async () => {
  let call = 0;
  const geo = {
    getCurrentPosition: (success, error) => (call++ === 0 ? error({ code: 2 }) : success(position(1, 1))),
    watchPosition() {},
    clearWatch() {},
  };
  const ui = setup({ geo, routes: { '/api/air': fail(502, { error: 'Air quality data is unavailable right now.' }) } });
  await ui.button.fire('click'); // device cannot locate
  assert.equal(ui.button.disabled, false);
  assert.match(ui.status.textContent, /System Settings/);
  await ui.button.fire('click'); // upstream fails
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(ui.button.disabled, false);
  assert.match(ui.status.textContent, /unavailable/);
});

test('permission denied turns off following and explains how to continue', async () => {
  let watchError;
  const geo = { getCurrentPosition() {}, watchPosition: (_s, e) => ((watchError = e), 7), clearWatch() {} };
  const ui = setup({ geo });
  ui.follow.checked = true;
  await ui.follow.fire('change');
  watchError({ code: 1 });
  assert.equal(ui.follow.checked, false);
  assert.match(ui.status.textContent, /blocked/);
});

test('following only looks up again after real movement', async () => {
  let onMove;
  const geo = { getCurrentPosition() {}, watchPosition: (s) => ((onMove = s), 1), clearWatch() {} };
  const ui = setup({ geo, routes: { '/api/air': ok(airReply) } });
  ui.follow.checked = true;
  await ui.follow.fire('change');
  onMove(position(17.38, 78.46));
  await new Promise((r) => setTimeout(r, 0));
  onMove(position(17.381, 78.461)); // about 150 m: ignored
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(ui.urls.length, 1);
  onMove(position(17.45, 78.46)); // about 8 km: refetch
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(ui.urls.length, 2);
});

test('city search: several matches are listed, choosing one updates the air data', async () => {
  const two = [
    { label: 'Hyderabad, Telangana, India', lat: 17.38, lon: 78.46 },
    { label: 'Hyderabad, Sindh, Pakistan', lat: 25.39, lon: 68.37 },
  ];
  const ui = setup({ geo: undefined, routes: { '/api/places': ok({ results: two }), '/api/air': ok(airReply) } });
  ui.search.input.value = 'Hyderabad';
  await ui.search.button.fire('click');
  assert.equal(ui.search.list.children.length, 2);
  assert.match(ui.status.textContent, /Choose yours/);
  assert.equal(ui.search.button.disabled, false);
  await ui.search.list.children[1].children[0].fire('click');
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(ui.got[0].place, 'Hyderabad, Sindh, Pakistan');
  assert.deepEqual(ui.search.list.children, []);
});

test('city search: short input, no match, and server errors give clear guidance', async () => {
  const ui = setup({
    geo: undefined,
    routes: {
      '/api/places?q=zzzz': ok({ results: [] }),
      '/api/places?q=boom': fail(502, { error: 'Place search is unavailable right now.' }),
      '/api/places?q=spam': fail(429),
    },
  });
  ui.search.input.value = 'a';
  await ui.search.button.fire('click');
  assert.match(ui.status.textContent, /at least two letters/);
  ui.search.input.value = 'zzzz';
  await ui.search.button.fire('click');
  assert.match(ui.status.textContent, /No place found/);
  ui.search.input.value = 'boom';
  await ui.search.button.fire('click');
  assert.match(ui.status.textContent, /unavailable/);
  ui.search.input.value = 'spam';
  await ui.search.button.fire('click');
  assert.match(ui.status.textContent, /Too many/);
  assert.equal(ui.search.button.disabled, false, 'never stuck');
  assert.equal(ui.got.length, 0);
});

test('Enter in the city box runs the search instead of submitting the form', async () => {
  const ui = setup({ geo: undefined, routes: { '/api/places': ok({ results: [] }) } });
  ui.search.input.value = 'Delhi';
  let prevented = false;
  await ui.search.input.fire('keydown', { key: 'Enter', preventDefault: () => (prevented = true) });
  assert.equal(prevented, true);
  assert.match(ui.urls[0], /q=Delhi/);
});
