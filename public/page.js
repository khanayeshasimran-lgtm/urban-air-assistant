// Page logic: reads the form, keeps the live results in sync and talks to the API. Nothing runs on import;
// app.js calls init() once the page is ready, and tests call it against a fresh jsdom page.
// Rendering lives in render.js, network calls in api.js, location handling in location.js.
import { analyse } from '/shared/exposure.js';
import { initLocation } from '/location.js';
import { $, el } from '/dom.js';
import { post, getStatus } from '/api.js';
import { renderSummary, renderActions, renderPlan, hazeLevel, setContentLanguage } from '/render.js';

let airWindow = null; // today's cleanest and worst hours, set by the location lookup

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
    language: $('language').value,
    ...(airWindow ? { airWindow } : {}),
  };
}

function update() {
  const profile = readProfile();
  const analysis = analyse(profile);
  const label = `${profile.aqi}, ${analysis.category.name}`;
  $('aqi-out').textContent = label; // category in words, so colour is never the only signal
  $('aqi').setAttribute('aria-valuetext', label);
  $('hours-out').textContent = String(profile.outdoorHours);
  $('live-cat').textContent = analysis.category.name; // phone-only readout that stays in view while the form is edited
  $('live-cig').textContent = `${analysis.baseline.cigarettes.toFixed(1)} cigarettes a day for you`;
  $('outdoorHours').setAttribute('aria-valuetext', `${profile.outdoorHours} hours`);
  renderSummary($('summary-body'), profile, analysis);
  renderActions($('actions-body'), analysis);
  $('haze').style.setProperty('--h', hazeLevel(profile.aqi).toFixed(2));
}

// Coalesce bursts of input events (dragging a slider) into one render per frame.
let frame = 0;
function scheduleUpdate() {
  if (frame) return;
  frame = requestAnimationFrame(() => {
    frame = 0;
    update();
  });
}

const failureMessage = (err) => (err.name === 'AbortError' ? 'That took too long. Please try again.' : err.message);

let planRequest = null;

async function writePlan() {
  const btn = $('plan-btn');
  const box = $('plan');
  const status = $('plan-status');
  planRequest?.abort(); // only the latest request matters
  planRequest = new AbortController();
  const mine = planRequest;
  const profile = readProfile();
  btn.disabled = true;
  btn.setAttribute('aria-busy', 'true');
  btn.textContent = 'Writing…';
  status.textContent = 'Writing your plan…';
  box.replaceChildren(el('p', 'Writing your plan…', 'help'));
  try {
    renderPlan(box, await post('/api/plan', profile, mine.signal), profile.language);
    $('print-btn').hidden = false;
    status.textContent = 'Your plan is ready.';
    box.focus(); // move keyboard and screen-reader users to the result
  } catch (err) {
    if (mine.signal.aborted && planRequest !== mine) return; // superseded by a newer click
    box.replaceChildren(el('p', failureMessage(err), 'help'));
    status.textContent = failureMessage(err);
  } finally {
    if (planRequest === mine) {
      btn.disabled = false;
      btn.removeAttribute('aria-busy');
      btn.textContent = 'Write it again';
    }
  }
}

async function askQuestion() {
  const q = $('question').value.trim();
  const out = $('answer');
  if (q.length < 3) {
    setContentLanguage(out, 'en').textContent = 'Type a question of at least three characters.';
    return;
  }
  const btn = $('ask-btn');
  const profile = readProfile();
  btn.disabled = true;
  setContentLanguage(out, 'en').textContent = 'Thinking…';
  try {
    const { answer, source } = await post('/api/ask', { profile, question: q });
    out.textContent = answer;
    setContentLanguage(out, source === 'ai' ? profile.language : 'en');
  } catch (err) {
    setContentLanguage(out, 'en').textContent = failureMessage(err);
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
    const lead = airWindow.day === 'tomorrow' ? 'Tomorrow’s cleanest time to go out' : 'Cleanest time to go out';
    parts.push(
      `${lead}: ${hh(airWindow.bestStart)} to ${hh(airWindow.bestEnd)} (about AQI ${airWindow.bestAqi}). Worst: ${hh(airWindow.worstStart)} to ${hh(airWindow.worstEnd)} (about AQI ${airWindow.worstAqi}).`,
    );
  }
  parts.push('Modelled estimate from Open-Meteo.');
  $('air-info').textContent = parts.join(' ');
  update();
}

/** Tells people up front whether an AI model is connected, so the button's promise is honest. */
async function showAiStatus() {
  const status = await getStatus();
  if (!status) return;
  $('plan-intro').textContent = status.ai
    ? `${status.provider} drafts a day-by-day routine, indoor air tricks, greener swaps and community ideas from your answers.`
    : 'No AI model is connected on this server, so you will get built-in guidance based on the same numbers. Add an API key to enable AI-written plans.';
}

/** Wires the page: event handlers, location lookup, first render and the AI status line. */
export function init() {
  airWindow = null;
  planRequest = null;
  frame = 0;
  $('profile').addEventListener('input', scheduleUpdate);
  $('profile').addEventListener('submit', (e) => e.preventDefault());
  $('plan-btn').addEventListener('click', writePlan);
  $('ask-btn').addEventListener('click', askQuestion);
  $('print-btn').addEventListener('click', () => window.print());
  initLocation({
    button: $('locate-btn'),
    follow: $('follow'),
    status: $('loc-status'),
    onAir: applyAir,
    search: { input: $('city'), button: $('search-btn'), list: $('place-results') },
  });
  update();
  showAiStatus();
}
