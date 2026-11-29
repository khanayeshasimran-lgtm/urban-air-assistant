import { test } from 'node:test';
import assert from 'node:assert/strict';
import axe from 'axe-core';
import { mountPage, settle, fakeFetch } from '../testkit/dom.js';
import { HAZE_MAX } from '../public/render.js';
import { init } from '../public/page.js';
import { getStatus } from '../public/api.js';
import { fallbackNarrative } from '../src/fallback.js';
import { analyse } from '../src/shared/exposure.js';

// These tests run the real public/index.html and the real front-end modules in jsdom, with only the
// network replaced. They cover what users see and what assistive technology is told.

/** Mounts a fresh page, wires it with the real page logic and waits for its first render. */
async function openApp(routes = {}) {
  const fetch = fakeFetch({ '/api/status': { body: { ai: true, provider: 'Gemini' } }, ...routes });
  const window = mountPage({ fetch });
  init();
  await settle();
  const $ = (id) => window.document.getElementById(id);
  const type = (id, value) => {
    $(id).value = value;
    $('profile').dispatchEvent(new window.Event('input', { bubbles: true }));
  };
  return { window, document: window.document, $, type, fetch };
}

const sampleProfile = {
  aqi: 280,
  outdoorHours: 3,
  commute: 'two_wheeler',
  peakHours: true,
  mask: 'none',
  windows: 'open',
  purifier: false,
  cooking: 'lpg',
  kids: false,
  elderly: false,
  respiratory: false,
  pregnant: false,
  city: '',
  language: 'en',
};
const sampleNarrative = () => fallbackNarrative(sampleProfile, analyse(sampleProfile));

test('first render: category, headline, three bars and ranked changes', async () => {
  const { $, document } = await openApp();
  assert.match($('summary-body').querySelector('.cat').textContent, /Very unhealthy|Unhealthy/);
  assert.match($('summary-body').querySelector('.big').textContent, /cigarettes$/);
  assert.equal(document.querySelectorAll('#summary-body .bar').length, 3);
  const savings = [...document.querySelectorAll('#actions-body .save')].map((n) => Number(n.firstChild.textContent.replace(/[^\d]/g, '')));
  assert.ok(savings.length >= 3);
  assert.deepEqual(
    savings,
    [...savings].sort((a, b) => b - a),
    'biggest effect first',
  );
  for (const n of document.querySelectorAll('#actions-body .save'))
    assert.match(n.textContent, /reduces your exposure by about \d+ percent/);
});

test('moving the AQI slider re-renders, and the value is announced in words', async () => {
  const { $, type } = await openApp();
  type('aqi', '30');
  await settle();
  assert.equal($('summary-body').querySelector('.cat').textContent, 'Good');
  assert.match($('actions-body').textContent, /Nothing more to add/);
  assert.equal($('aqi-out').textContent, '30, Good');
  assert.equal($('aqi').getAttribute('aria-valuetext'), '30, Good');
});

test('the haze follows AQI and never exceeds the contrast-safe maximum', async () => {
  const { $, type } = await openApp();
  type('aqi', '500');
  await settle();
  assert.equal(Number($('haze').style.getPropertyValue('--h')), HAZE_MAX);
  type('aqi', '0');
  await settle();
  assert.equal(Number($('haze').style.getPropertyValue('--h')), 0);
});

test('vulnerable households get a note once the air is unhealthy', async () => {
  const { $, type } = await openApp();
  $('kids').checked = true;
  type('aqi', '250');
  await settle();
  assert.match($('summary-body').textContent, /Your household includes children/);
  type('aqi', '60');
  await settle();
  assert.doesNotMatch($('summary-body').textContent, /Your household includes/);
});

test('the plan button tells the truth about whether an AI model is connected', async () => {
  const on = await openApp();
  assert.match(on.$('plan-intro').textContent, /^Gemini drafts/);
  const off = await openApp({ '/api/status': { body: { ai: false, provider: null } } });
  assert.match(off.$('plan-intro').textContent, /No AI model is connected/);
  const down = await openApp({ '/api/status': { status: 500, body: {} } });
  assert.match(down.$('plan-intro').textContent.trim(), /^Drafts a day-by-day/, 'unchanged when status is unknown');
});

test('a plan is sent with the chosen language, rendered as plain text, and tagged with its language', async () => {
  const hostile = {
    ...sampleNarrative(),
    summary: '<img src=x onerror=alert(1)> Stay in today.',
    indoor: ['<script>alert(1)</script>', 'Seal gaps.'],
  };
  const { $, type, document, fetch, window } = await openApp({
    '/api/plan': { body: { source: 'ai', provider: 'Gemini', narrative: hostile } },
  });
  type('language', 'hi');
  $('plan-btn').click();
  await settle();

  assert.equal(fetch.calls.find((c) => c.path === '/api/plan').body.language, 'hi');
  assert.equal(document.querySelector('#plan img'), null, 'markup must not be parsed');
  assert.equal(document.querySelector('#plan script'), null);
  assert.match($('plan').textContent, /<img src=x onerror=alert\(1\)> Stay in today\./);
  assert.equal($('plan').querySelector('p').lang, 'hi');
  assert.equal($('plan').querySelector('li').lang, 'hi');
  assert.equal($('plan').querySelector('h3').getAttribute('lang'), null, 'headings stay in the page language');
  assert.match($('plan').querySelector('.badge').textContent, /Written by Gemini/);
  assert.equal($('print-btn').hidden, false);
  assert.equal($('plan-status').textContent, 'Your plan is ready.');
  assert.equal(document.activeElement, $('plan'), 'focus moves to the result');
  assert.equal($('plan-btn').textContent, 'Write it again');
  assert.equal($('plan-btn').disabled, false);
  assert.ok(window.document.querySelectorAll('#plan h3').length === 4);
});

test('right-to-left languages set the reading direction on the generated text only', async () => {
  const { $, type } = await openApp({ '/api/plan': { body: { source: 'ai', provider: 'Gemini', narrative: sampleNarrative() } } });
  type('language', 'ur');
  $('plan-btn').click();
  await settle();
  assert.equal($('plan').querySelector('li').dir, 'rtl');
  assert.equal($('plan').getAttribute('dir'), null);
});

test('the built-in fallback is labelled English, and says so when another language was chosen', async () => {
  const { $, type } = await openApp({ '/api/plan': { body: { source: 'fallback', narrative: sampleNarrative() } } });
  type('language', 'ta');
  $('plan-btn').click();
  await settle();
  assert.equal($('plan').querySelector('li').lang, 'en');
  assert.match($('plan').querySelector('.badge').textContent, /English only/);
});

test('a failed plan shows the server message, announces it and re-enables the button', async () => {
  const { $ } = await openApp({ '/api/plan': { status: 400, body: { error: 'Invalid input', details: ['aqi: Too big'] } } });
  $('plan-btn').click();
  await settle();
  assert.equal($('plan').textContent, 'aqi: Too big');
  assert.equal($('plan-status').textContent, 'aqi: Too big');
  assert.equal($('plan-btn').disabled, false);
  assert.equal($('plan-btn').hasAttribute('aria-busy'), false);
});

test('rate limiting is explained in plain words', async () => {
  const { $ } = await openApp({ '/api/plan': { status: 429, body: {} } });
  $('plan-btn').click();
  await settle();
  assert.match($('plan').textContent, /Too many requests/);
});

test('asking: needs a real question, then shows the answer in the chosen language', async () => {
  const { $, type, fetch } = await openApp({
    '/api/ask': { body: { source: 'ai', provider: 'Gemini', answer: 'Keep the children indoors today.' } },
  });
  $('ask-btn').click();
  await settle();
  assert.match($('answer').textContent, /at least three characters/);
  assert.equal(
    fetch.calls.some((c) => c.path === '/api/ask'),
    false,
  );

  type('language', 'hi');
  $('question').value = 'Can the kids play outside?';
  $('ask-btn').click();
  await settle();
  assert.equal($('answer').textContent, 'Keep the children indoors today.');
  assert.equal($('answer').lang, 'hi');
  assert.equal(fetch.calls.find((c) => c.path === '/api/ask').body.question, 'Can the kids play outside?');
  assert.equal($('ask-btn').disabled, false);
});

test('a fallback answer is tagged English even when another language is chosen', async () => {
  const { $, type } = await openApp({ '/api/ask': { body: { source: 'fallback', answer: 'Keep windows closed.' } } });
  type('language', 'hi');
  $('question').value = 'Should I open windows?';
  $('ask-btn').click();
  await settle();
  assert.equal($('answer').lang, 'en');
});

test('automated accessibility audit (axe-core) finds no violations before and after a plan is written', async () => {
  const { window, $ } = await openApp({ '/api/plan': { body: { source: 'ai', provider: 'Gemini', narrative: sampleNarrative() } } });
  window.eval(axe.source);
  // jsdom does no layout, so the rules that need real rendering are covered by the contrast tests and a browser run.
  const config = { rules: { 'color-contrast': { enabled: false }, 'target-size': { enabled: false } } };
  const audit = async () =>
    Array.from((await window.axe.run(window.document, config)).violations, (v) => `${v.id}: ${v.nodes.map((n) => n.target).join(' | ')}`); // Array.from: results come from jsdom's realm
  assert.deepEqual(await audit(), []);
  $('plan-btn').click();
  await settle();
  assert.deepEqual(await audit(), []);
});

test('the entry point wires the page when loaded, as the browser does', async () => {
  mountPage({ fetch: fakeFetch({ '/api/status': { body: { ai: false, provider: null } } }) });
  await import('../public/app.js');
  await settle();
  assert.match(globalThis.document.getElementById('summary-body').textContent, /cigarettes/);
});

test('the status call never throws: a network failure just means "unknown"', async () => {
  mountPage({
    fetch: async () => {
      throw new TypeError('offline');
    },
  });
  assert.equal(await getStatus(), null);
});

test('the exposure is drawn as cigarettes, the last one partly smoked, and hidden from screen readers', async () => {
  const { $, type, document } = await openApp();
  type('aqi', '150');
  await settle();
  const row = $('summary-body').querySelector('.cigs');
  assert.equal(row.getAttribute('aria-hidden'), 'true');
  const ambient = Number($('summary-body').querySelector('.big').textContent.replace(' cigarettes', ''));
  const burns = [...row.querySelectorAll('.burn')].map((n) => Number.parseInt(n.style.width, 10));
  assert.equal(burns.length, Math.ceil(ambient));
  assert.equal(burns[0], 100);
  const fraction = ambient - Math.floor(ambient);
  if (fraction > 0) assert.ok(Math.abs(burns.at(-1) - fraction * 100) <= 5, 'last cigarette is partly smoked (headline is rounded to 0.1)');
  type('aqi', '500');
  await settle();
  assert.equal(document.querySelectorAll('#summary-body .cig').length, 12, 'capped so the row stays readable');
  assert.equal($('summary-body').querySelector('.more').textContent, '+');
});

test('each change shows an impact meter, with the biggest change filling it', async () => {
  const { document } = await openApp();
  const widths = [...document.querySelectorAll('#actions-body .meter > span')].map((n) => Number.parseFloat(n.style.width));
  assert.ok(widths.length >= 3);
  assert.equal(Math.round(widths[0]), 100);
  assert.deepEqual(
    widths,
    [...widths].sort((a, b) => b - a),
  );
  for (const m of document.querySelectorAll('#actions-body .meter')) assert.equal(m.getAttribute('aria-hidden'), 'true');
});

test('the day plan is a timeline whose time labels are separate elements', async () => {
  const { $ } = await openApp({ '/api/plan': { body: { source: 'ai', provider: 'Gemini', narrative: sampleNarrative() } } });
  $('plan-btn').click();
  await settle();
  const day = $('plan').querySelector('ul.day');
  assert.ok(day);
  assert.ok(day.querySelectorAll('li > strong.when').length >= 3);
});

test('the phone readout mirrors the live numbers and is hidden from assistive technology', async () => {
  const { $, type } = await openApp();
  assert.equal($('live').getAttribute('aria-hidden'), 'true');
  type('aqi', '30');
  await settle();
  assert.equal($('live-cat').textContent, 'Good');
  assert.match($('live-cig').textContent, /^\d+\.\d cigarettes a day for you$/);
});

test('the form is organised into named groups, each with a legend', async () => {
  const { document } = await openApp();
  const legends = [...document.querySelectorAll('#profile fieldset.group > legend')].map((l) => l.textContent);
  assert.deepEqual(legends, ['Air today', 'Who lives with you', 'Your day', 'Your home', 'Language']);
});
