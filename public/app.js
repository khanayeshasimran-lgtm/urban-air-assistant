import { analyse, CATEGORIES } from '/shared/exposure.js';
import { initLocation } from '/location.js';

const $ = (id) => document.getElementById(id);
const CAT_COLORS = ['#3aa655', '#e5c100', '#f08a24', '#d93f3f', '#8a3d9e', '#6b1e2e'];
const REQUEST_TIMEOUT_MS = 25_000;
let airWindow = null; // today's cleanest and worst hours, set by the location lookup

// Build DOM with textContent only: model output is never interpreted as HTML.
function el(tag, text, className) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function readProfile() {
  return {
    city: $('city').value.trim(),
    aqi: Number($('aqi').value),
    outdoorHours: Number($('outdoorHours').value),
    commute: $('commute').value,
    peakHours: $('peakHours').value === 'true',
    mask: $('mask').value,
    windows: $('windows').value,
    purifier: $('purifier').value === 'true',
    cooking: $('cooking').value,
    kids: $('kids').checked,
    elderly: $('elderly').checked,
    respiratory: $('respiratory').checked,
    pregnant: $('pregnant').checked,
    ...(airWindow ? { airWindow } : {}),
  };
}

function renderSummary(profile, a) {
  const root = $('summary');
  root.replaceChildren();
  const catIndex = CATEGORIES.findIndex((c) => profile.aqi <= c.max);
  const cat = el('span', a.category.name, 'cat');
  cat.style.borderColor = CAT_COLORS[catIndex];
  const title = el('h2', 'Today’s air and your exposure', 'visually-hidden');
  title.id = 'summary-title';
  const ambientCig = a.baseline.ambient / 22;
  root.append(title, cat, el('p', `${ambientCig.toFixed(1)} cigarettes`, 'big'));
  root.append(el('p', `Outdoor air is about ${Math.round(a.baseline.ambient)} µg/m³ of PM2.5, about ${ambientCig.toFixed(1)} cigarettes for someone standing in it all day. ${a.category.advice}`));

  const vulnerable = [profile.kids && 'children', profile.elderly && 'older adults', profile.respiratory && 'people with lung or heart conditions', profile.pregnant && 'pregnancy'].filter(Boolean);
  if (vulnerable.length && profile.aqi > 100) {
    root.append(el('p', `Your household includes ${vulnerable.join(', ')}, who feel smog sooner and harder, so the steps below matter most for them.`));
  }

  const max = Math.max(ambientCig, 0.1);
  const bars = el('div', undefined, 'bars');
  bars.setAttribute('role', 'list');
  for (const [label, value, cls] of [['Outdoor air', ambientCig, ''], ['You today', a.baseline.cigarettes, ''], ['With every step', a.withPlan.cigarettes, 'plan']]) {
    const row = el('div', undefined, `bar ${cls}`.trim());
    row.setAttribute('role', 'listitem');
    const track = el('span', undefined, 'track');
    const fill = el('span', undefined, 'fill');
    fill.style.width = `${Math.max(2, (value / max) * 100)}%`;
    track.append(fill);
    row.append(el('span', label), track, el('strong', value.toFixed(1)));
    bars.append(row);
  }
  root.append(bars);
  const cut = Math.round(a.totalSavingPct);
  root.append(el('p', cut > 0 ? `Doing everything below would cut your personal exposure by about ${cut}%. Bars show cigarette-equivalents per day.` : 'Your routine is already well protected. Ask below for ways to keep it up.', 'help'));
  $('haze').style.setProperty('--h', ((profile.aqi / 500) * 0.45).toFixed(2));
}

function renderActions(a) {
  const root = $('actions');
  root.replaceChildren();
  const h = el('h2', 'Your changes, biggest effect first');
  h.id = 'actions-title';
  root.append(h);
  if (!a.actions.length) root.append(el('p', 'Nothing more to add from these answers.', 'help'));
  for (const act of a.actions) {
    const d = el('div', undefined, 'act');
    const save = el('span', `−${Math.round(act.savingPct)}%`, 'save');
    save.setAttribute('aria-label', `reduces your exposure by about ${Math.round(act.savingPct)} percent`);
    d.append(save, el('strong', act.title), el('p', act.why), el('p', `Also: ${act.bonus}`));
    root.append(d);
  }
}

function update() {
  const profile = readProfile();
  $('aqi-out').textContent = String(profile.aqi);
  $('hours-out').textContent = String(profile.outdoorHours);
  const a = analyse(profile);
  renderSummary(profile, a);
  renderActions(a);
}

async function post(path, body) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), REQUEST_TIMEOUT_MS);
  try {
    const res = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: ctrl.signal });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(res.status === 429 ? 'Too many requests. Please wait a minute and try again.' : data.details?.[0] ?? data.error ?? 'Request failed');
    return data;
  } finally {
    clearTimeout(timer);
  }
}

function section(parent, heading, items, render) {
  parent.append(el('h3', heading));
  const ul = el('ul');
  for (const item of items) {
    const li = el('li');
    render(li, item);
    ul.append(li);
  }
  parent.append(ul);
}

async function writePlan() {
  const btn = $('plan-btn');
  const box = $('plan');
  btn.disabled = true;
  btn.textContent = 'Writing…';
  box.replaceChildren(el('p', 'Writing your plan…', 'help'));
  try {
    const { source, narrative: n } = await post('/api/plan', readProfile());
    box.replaceChildren(el('p', n.summary));
    box.append(el('p', source === 'ai' ? 'Written by Grok for this household.' : 'Built-in guidance (the AI assistant is offline).', 'badge'));
    section(box, 'Your day', n.daily, (li, i) => {
      li.append(el('strong', `${i.when}: `), document.createTextNode(`${i.action} `), el('span', i.impact, 'help'));
    });
    section(box, 'Indoor air', n.indoor, (li, i) => (li.textContent = i));
    section(box, 'Greener swaps', n.swaps, (li, i) => (li.textContent = i));
    section(box, 'With your neighbours', n.community, (li, i) => (li.textContent = i));
  } catch (err) {
    box.replaceChildren(el('p', err.name === 'AbortError' ? 'That took too long. Please try again.' : err.message, 'help'));
  } finally {
    btn.disabled = false;
    btn.textContent = 'Write it again';
  }
}

async function askQuestion() {
  const q = $('question').value.trim();
  const out = $('answer');
  if (q.length < 3) {
    out.textContent = 'Type a question of at least three characters.';
    return;
  }
  const btn = $('ask-btn');
  btn.disabled = true;
  out.textContent = 'Thinking…';
  try {
    out.textContent = (await post('/api/ask', { profile: readProfile(), question: q })).answer;
  } catch (err) {
    out.textContent = err.name === 'AbortError' ? 'That took too long. Please try again.' : err.message;
  } finally {
    btn.disabled = false;
  }
}

const hh = (h) => `${String(h % 24).padStart(2, '0')}:00`;

function applyAir(d) {
  $('aqi').value = String(d.aqi);
  if (d.place) $('city').value = d.place;
  airWindow = d.airWindow ?? null;
  const parts = [`Right now near ${d.place || 'you'}: AQI ${d.aqi}${d.updated ? ` (as of ${d.updated.slice(11)})` : ''}.`];
  if (airWindow) {
    parts.push(`Cleanest time to go out: ${hh(airWindow.bestStart)} to ${hh(airWindow.bestEnd)} (about AQI ${airWindow.bestAqi}). Worst: ${hh(airWindow.worstStart)} to ${hh(airWindow.worstEnd)} (about AQI ${airWindow.worstAqi}).`);
  }
  parts.push('Modelled estimate from Open-Meteo.');
  $('air-info').textContent = parts.join(' ');
  update();
}

$('profile').addEventListener('input', update);
$('profile').addEventListener('submit', (e) => e.preventDefault());
$('plan-btn').addEventListener('click', writePlan);
$('ask-btn').addEventListener('click', askQuestion);
initLocation({ button: $('locate-btn'), follow: $('follow'), status: $('loc-status'), onAir: applyAir });
update();
