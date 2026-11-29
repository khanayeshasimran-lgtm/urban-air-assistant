// Mounts the real public/index.html in jsdom and exposes the browser globals the front-end modules use.
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';

const html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');

/** Replaces the page with a fresh copy of index.html and returns the jsdom window. */
export function mountPage({ fetch } = {}) {
  const dom = new JSDOM(html, { url: 'http://localhost:3000/', pretendToBeVisual: true, runScripts: 'outside-only' });
  const { window } = dom;
  const define = (name, value) => Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
  define('window', window);
  define('document', window.document);
  define('requestAnimationFrame', (fn) => setTimeout(fn, 0));
  define('fetch', fetch ?? (async () => ({ ok: false, status: 503, json: async () => ({}) })));
  return window;
}

/** Waits for pending promises and timers (one macrotask turn) so async handlers can finish. */
export const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

/** A fetch stand-in: routes by path to JSON bodies. Records every call for assertions. */
export function fakeFetch(routes) {
  const calls = [];
  const impl = async (url, init = {}) => {
    const path = String(url).split('?')[0];
    calls.push({ path, body: init.body ? JSON.parse(init.body) : undefined });
    const route = routes[path];
    if (!route) return { ok: false, status: 404, json: async () => ({ error: 'Not found' }) };
    const { status = 200, body } = typeof route === 'function' ? await route(init) : route;
    return { ok: status < 400, status, json: async () => body };
  };
  impl.calls = calls;
  return impl;
}
