import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { HAZE_MAX } from '../public/render.js';

// Static accessibility guards for the shipped HTML and CSS. They cannot replace a screen-reader pass,
// but they stop the most common regressions (missing labels, broken ARIA references, low contrast).

const html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
// The stylesheet is compacted before matching, so these checks do not depend on how it is formatted.
const css = readFileSync(new URL('../public/styles.css', import.meta.url), 'utf8')
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .replace(/\s*([{}:;,])\s*/g, '$1')
  .replace(/\s+/g, ' ')
  .trim();
const tags = (name) => [...html.matchAll(new RegExp(`<${name}\\b([^>]*)>`, 'gi'))].map((m) => m[1]);
const attr = (s, name) => new RegExp(`\\b${name}="([^"]*)"`, 'i').exec(s)?.[1];
const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]);

test('document basics: language, title, viewport that allows zoom, one h1', () => {
  assert.match(html, /<html lang="en">/);
  assert.match(html, /<title>[^<]{5,}<\/title>/);
  const viewport = attr(
    tags('meta').find((m) => /name="viewport"/.test(m)),
    'content',
  );
  assert.doesNotMatch(viewport, /user-scalable\s*=\s*(no|0)|maximum-scale\s*=\s*1(\.0)?\b/);
  assert.equal(tags('h1').length, 1);
});

test('landmarks and a working skip link', () => {
  for (const l of ['header', 'main', 'footer']) assert.equal(tags(l).length, 1, l);
  const skip = /<a class="skip" href="#([^"]+)"/.exec(html)?.[1];
  assert.ok(skip && ids.includes(skip), 'skip link target exists');
});

test('ids are unique and every ARIA / label reference resolves', () => {
  assert.equal(new Set(ids).size, ids.length, 'duplicate id');
  for (const m of html.matchAll(/\b(aria-labelledby|aria-describedby|for)="([^"]+)"/g)) {
    for (const ref of m[2].split(/\s+/)) assert.ok(ids.includes(ref), `${m[1]} -> #${ref} is missing`);
  }
});

test('every form control has an accessible name', () => {
  const labelledFor = new Set([...html.matchAll(/<label[^>]*\bfor="([^"]+)"/g)].map((m) => m[1]));
  const wrapped = [...html.matchAll(/<label\b[^>]*>(.*?)<\/label>/gs)].map((m) => m[1]);
  for (const kind of ['input', 'select', 'textarea']) {
    for (const a of tags(kind)) {
      const id = attr(a, 'id');
      const inWrapper = wrapped.some((w) => id && w.includes(`id="${id}"`));
      assert.ok(
        labelledFor.has(id) || inWrapper || attr(a, 'aria-label') || attr(a, 'aria-labelledby'),
        `<${kind} ${a.trim()}> has no label`,
      );
    }
  }
});

test('buttons are typed and named; no positive tabindex; no images without alt', () => {
  for (const b of html.matchAll(/<button\b([^>]*)>(.*?)<\/button>/gs)) {
    assert.equal(attr(b[1], 'type'), 'button', `button "${b[2]}" needs type`);
    assert.ok(b[2].trim().length > 0 || attr(b[1], 'aria-label'));
  }
  for (const m of html.matchAll(/tabindex="(-?\d+)"/g)) assert.ok(Number(m[1]) <= 0, 'positive tabindex');
  for (const img of tags('img')) assert.ok(attr(img, 'alt') !== undefined, 'img without alt');
});

test('dynamic results are announced politely, and the result region is focusable for the skip link', () => {
  assert.match(html, /id="loc-status"[^>]*role="status"/);
  assert.match(html, /id="plan-status"[^>]*role="status"/);
  assert.match(html, /id="answer"[^>]*role="status"/);
  assert.match(html, /id="results" tabindex="-1"/);
});

test('CSS honours user preferences and keeps visible focus', () => {
  assert.match(css, /:focus-visible\{[^}]*outline:\s*3px/);
  assert.match(css, /prefers-reduced-motion/);
  assert.match(css, /prefers-color-scheme:\s*dark/);
  assert.match(css, /forced-colors:\s*active/);
  assert.match(css, /\.visually-hidden/);
  // Removing an outline is only acceptable on the results container, which is focused by script (tabindex=-1), not by users.
  for (const m of css.matchAll(/([^{}]+)\{[^}]*outline:\s*(?:none|0)\b/g))
    assert.equal(m[1].trim(), '#results', `outline removed on ${m[1].trim()}`);
});

// ---- WCAG contrast of the real palette ----
const expand = (h) => (h.length === 4 ? `#${[...h.slice(1)].map((c) => c + c).join('')}` : h);
const lum = (hex) => {
  const h = expand(hex);
  const [r, g, b] = [1, 3, 5]
    .map((i) => parseInt(h.slice(i, i + 2), 16) / 255)
    .map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const ratio = (a, b) => {
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};
const vars = (block) => Object.fromEntries([...block.matchAll(/--([\w-]+):(#[0-9a-f]{3,6})/gi)].map((m) => [m[1], m[2]]));
const light = vars(/:root\{([^}]*)\}/.exec(css)[1]);
const dark = vars(/prefers-color-scheme:dark\)\{:root\{([^}]*)\}/.exec(css)[1]);

for (const [name, t] of [
  ['light', light],
  ['dark', dark],
]) {
  test(`${name} theme: text contrast meets WCAG AA (4.5:1)`, () => {
    for (const [fg, bg] of [
      ['ink', 'surface'],
      ['ink', 'bg'],
      ['muted', 'surface'],
      ['muted', 'bg'],
      ['on-accent', 'accent'],
      ['accent', 'surface'],
      ['accent', 'bg'],
    ]) {
      assert.ok(ratio(t[fg], t[bg]) >= 4.5, `${name}: ${fg} on ${bg} is ${ratio(t[fg], t[bg]).toFixed(2)}`);
    }
  });
  test(`${name} theme: chart bars and borders meet non-text contrast (3:1)`, () => {
    assert.ok(ratio(t.bar, t.line) >= 3, `bar vs track ${ratio(t.bar, t.line).toFixed(2)}`);
    assert.ok(ratio(t.accent, t.line) >= 3, `accent bar vs track ${ratio(t.accent, t.line).toFixed(2)}`);
    assert.ok(ratio(t.muted, t.surface) >= 3, 'input borders use --muted');
    assert.ok(ratio(t.ember, t.line) >= 3, `ember bar vs track ${ratio(t.ember, t.line).toFixed(2)}`);
    assert.ok(ratio(t.ember, t.surface) >= 3, `ember outline vs card ${ratio(t.ember, t.surface).toFixed(2)}`);
  });
}

// ---- The smog haze tints the page background; text that sits directly on it must still pass ----
const rgb = (hex) => [1, 3, 5].map((i) => parseInt(expand(hex).slice(i, i + 2), 16));
const lumRgb = (c) => {
  const [r, g, b] = c.map((v) => v / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const ratioRgb = (a, b) => {
  const [hi, lo] = [lumRgb(a), lumRgb(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};
const blend = (bg, tint, alpha) => bg.map((v, i) => v * (1 - alpha) + tint[i] * alpha);

// .haze{...linear-gradient(180deg,rgba(R,G,B,var(--h,.1)),rgba(R,G,B,calc(var(--h,.1)*.6)))}
const hazeMatch =
  /\.haze\{[^}]*linear-gradient\(180deg,rgba\((\d+),(\d+),(\d+),var\(--h,[\d.]+\)\),rgba\((\d+),(\d+),(\d+),calc\(var\(--h,[\d.]+\)\s*\*\s*([\d.]+)\)\)\)/.exec(
    css,
  );

test('the haze stylesheet rule can be parsed (so the contrast check below is not vacuous)', () => {
  assert.ok(hazeMatch, 'could not find the .haze gradient in styles.css');
});

for (const [name, t] of [
  ['light', light],
  ['dark', dark],
]) {
  test(`${name} theme: text on the page background stays AA at the strongest haze (AQI 500)`, () => {
    const top = blend(rgb(t.bg), hazeMatch.slice(1, 4).map(Number), HAZE_MAX);
    const bottom = blend(rgb(t.bg), hazeMatch.slice(4, 7).map(Number), HAZE_MAX * Number(hazeMatch[7]));
    for (const [label, bg] of [
      ['top', top],
      ['bottom', bottom],
    ]) {
      for (const fg of ['ink', 'muted']) {
        const r = ratioRgb(rgb(t[fg]), bg);
        assert.ok(r >= 4.5, `${name}: ${fg} on the haze (${label}) is ${r.toFixed(2)}:1`);
      }
    }
  });
}
