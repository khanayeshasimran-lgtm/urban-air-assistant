// Pure rendering: take data, fill DOM nodes. No network, no global state, so it is easy to test.
import { CATEGORIES, PM_PER_CIGARETTE } from '/shared/exposure.js';
import { LANGUAGES } from '/shared/languages.js';
import { el } from '/dom.js';

/** One colour per AQI category, same order as CATEGORIES. Never the only signal: the name is always shown too. */
const CAT_COLORS = ['#3aa655', '#e5c100', '#f08a24', '#d93f3f', '#8a3d9e', '#6b1e2e'];

/**
 * Strongest tint of the smog haze behind the page (at AQI 500). Kept low enough that secondary text
 * still meets WCAG AA (4.5:1) on the tinted background in both themes; a test enforces this.
 */
export const HAZE_MAX = 0.3;
export const hazeLevel = (aqi) => (Math.min(500, Math.max(0, aqi)) / 500) * HAZE_MAX;

const BAR_ROWS = (ambient, a) => [
  ['Outdoor air', ambient, ''],
  ['You today', a.baseline.cigarettes, ''],
  ['With every step', a.withPlan.cigarettes, 'plan'],
];

function householdNote(profile) {
  const who = [
    profile.kids && 'children',
    profile.elderly && 'older adults',
    profile.respiratory && 'people with lung or heart conditions',
    profile.pregnant && 'pregnancy',
  ].filter(Boolean);
  return who.length && profile.aqi > 100
    ? `Your household includes ${who.join(', ')}, who feel smog sooner and harder, so the steps below matter most for them.`
    : null;
}

function renderBars(ambient, a) {
  const max = Math.max(ambient, a.baseline.cigarettes, a.withPlan.cigarettes, 0.1);
  const bars = el('div', undefined, 'bars');
  bars.setAttribute('role', 'list');
  for (const [label, value, cls] of BAR_ROWS(ambient, a)) {
    const row = el('div', undefined, `bar ${cls}`.trim());
    row.setAttribute('role', 'listitem');
    const track = el('span', undefined, 'track');
    track.setAttribute('aria-hidden', 'true');
    const fill = el('span', undefined, 'fill');
    fill.style.width = `${Math.max(2, (value / max) * 100)}%`;
    track.append(fill);
    const num = el('strong', value.toFixed(1));
    num.append(el('span', ' cigarettes per day', 'visually-hidden')); // read aloud; aria-label is not allowed on plain text elements
    row.append(el('span', label), track, num);
    bars.append(row);
  }
  return bars;
}

const MAX_CIGARETTES_SHOWN = 12;

/**
 * The exposure drawn as cigarettes, the last one partly smoked. Decorative (aria-hidden): the number
 * next to it carries the meaning for assistive technology.
 */
export function renderCigarettes(value) {
  const row = el('div', undefined, 'cigs');
  row.setAttribute('aria-hidden', 'true');
  const count = Math.min(MAX_CIGARETTES_SHOWN, Math.max(1, Math.ceil(value)));
  for (let i = 0; i < count; i++) {
    const smoked = Math.min(1, Math.max(0, value - i));
    const cig = el('span', undefined, 'cig');
    const burn = el('span', undefined, 'burn');
    burn.style.width = `${(smoked * 100).toFixed(0)}%`;
    cig.append(burn);
    row.append(cig);
  }
  if (value > MAX_CIGARETTES_SHOWN) row.append(el('span', '+', 'more'));
  return row;
}

/** Today's category, the cigarette-equivalent headline and the three comparison bars. */
export function renderSummary(root, profile, a) {
  root.replaceChildren();
  const catIndex = CATEGORIES.findIndex((c) => profile.aqi <= c.max);
  const cat = el('span', a.category.name, 'cat');
  cat.style.borderColor = CAT_COLORS[catIndex];
  const ambientCig = a.baseline.ambient / PM_PER_CIGARETTE;
  root.append(cat, el('p', `${ambientCig.toFixed(1)} cigarettes`, 'big'), renderCigarettes(ambientCig));
  root.append(
    el(
      'p',
      `Outdoor air is about ${Math.round(a.baseline.ambient)} µg/m³ of PM2.5, about ${ambientCig.toFixed(1)} cigarettes for someone standing in it all day. ${a.category.advice}`,
    ),
  );
  const note = householdNote(profile);
  if (note) root.append(el('p', note));
  root.append(renderBars(ambientCig, a));
  const cut = Math.round(a.totalSavingPct);
  root.append(
    el(
      'p',
      cut > 0
        ? `Doing everything below would cut your personal exposure by about ${cut}%. Bars show cigarette-equivalents per day.`
        : 'Your routine is already well protected. Ask below for ways to keep it up.',
      'help',
    ),
  );
}

/** The ranked list of changes, each with its direct effect as a percentage. */
export function renderActions(root, a) {
  root.replaceChildren();
  if (!a.actions.length) root.append(el('p', 'Nothing more to add from these answers.', 'help'));
  const top = Math.max(...a.actions.map((x) => x.savingPct), 1); // the biggest change fills its meter
  for (const act of a.actions) {
    const d = el('div', undefined, 'act');
    const pct = Math.round(act.savingPct);
    const save = el('span', undefined, 'save');
    save.append(el('span', `−${pct}%`), el('span', `, reduces your exposure by about ${pct} percent`, 'visually-hidden'));
    save.firstChild.setAttribute('aria-hidden', 'true');
    const meter = el('span', undefined, 'meter');
    meter.setAttribute('aria-hidden', 'true');
    const meterFill = el('span');
    meterFill.style.width = `${Math.max(3, (act.savingPct / top) * 100)}%`;
    meter.append(meterFill);
    d.append(save, el('strong', act.title), el('p', act.why), el('p', `Also: ${act.bonus}`), meter);
    root.append(d);
  }
}

function section(parent, heading, items, render, className) {
  parent.append(el('h3', heading));
  const ul = el('ul', undefined, className);
  for (const item of items) {
    const li = el('li');
    render(li, item);
    ul.append(li);
  }
  parent.append(ul);
}

/** Marks the language of a piece of text for screen readers and sets its reading direction (WCAG 3.1.2). */
export function setContentLanguage(node, code) {
  const known = Boolean(LANGUAGES[code]);
  node.lang = known ? code : 'en';
  node.dir = known ? LANGUAGES[code].dir : 'ltr';
  return node;
}

/** What to tell the person about who wrote this text, including the English-only fallback. */
export function sourceNote({ source, provider }, language) {
  if (source === 'ai') return `Written by ${provider ?? 'AI'} for this household.`;
  const english = language !== 'en' ? ' It is in English only; connect an AI key for other languages.' : '';
  return `Built-in guidance (the AI assistant is offline).${english}`;
}

/**
 * The written plan: summary, a day timetable, indoor hacks, swaps and community actions.
 * Only the generated text carries the plan's language; headings and notes stay in the page's English.
 */
export function renderPlan(box, { source, provider, narrative: n }, language = 'en') {
  const textLanguage = source === 'ai' ? language : 'en'; // the built-in fallback is English
  const mark = (node) => setContentLanguage(node, textLanguage);
  box.replaceChildren(mark(el('p', n.summary)));
  box.append(el('p', sourceNote({ source, provider }, language), 'badge'));
  section(
    box,
    'Your day',
    n.daily,
    (li, i) => {
      mark(li).append(el('strong', i.when, 'when'), document.createTextNode(` ${i.action} `), el('span', i.impact, 'help'));
    },
    'day',
  );
  for (const [heading, items] of [
    ['Indoor air', n.indoor],
    ['Greener swaps', n.swaps],
    ['With your neighbours', n.community],
  ]) {
    section(box, heading, items, (li, text) => {
      mark(li).textContent = text;
    });
  }
}
