import { analyse } from './shared/exposure.js';
import { narrativeSchema } from './schema.js';
import { buildPlanPrompt, buildAskPrompt } from './prompt.js';
import { fallbackNarrative } from './fallback.js';

const MAX_ANSWER_CHARS = 1200;

function parseJsonObject(text) {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start === -1 || end <= start) return null;
  try {
    return JSON.parse(text.slice(start, end + 1));
  } catch {
    return null;
  }
}

// Strip control characters and cap length: the browser only ever renders this as text.
// eslint-disable-next-line no-control-regex
const clean = (s) => s.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').trim().slice(0, MAX_ANSWER_CHARS);

export async function createPlan({ profile, llm, log = () => {} }) {
  const analysis = analyse(profile);
  if (llm) {
    try {
      const text = await llm.complete(buildPlanPrompt(profile, analysis));
      const checked = narrativeSchema.safeParse(parseJsonObject(text));
      if (checked.success) return { source: 'ai', narrative: checked.data };
      log('plan: model output failed validation');
    } catch (err) {
      log(`plan: model call failed (${err?.name ?? 'error'})`);
    }
  }
  return { source: 'fallback', narrative: fallbackNarrative(profile, analysis) };
}

export async function answerQuestion({ profile, question, llm, log = () => {} }) {
  const analysis = analyse(profile);
  if (llm) {
    try {
      const text = clean(await llm.complete(buildAskPrompt(profile, analysis, question)));
      if (text) return { source: 'ai', answer: text };
    } catch (err) {
      log(`ask: model call failed (${err?.name ?? 'error'})`);
    }
  }
  const top = analysis.actions[0];
  return {
    source: 'fallback',
    answer:
      'The AI assistant is unavailable right now, so here is the most useful general guidance: ' +
      (top ? `${top.title}. ${top.why}` : 'keep windows shut, wear a snug N95 outside, and stay indoors during the worst hours.') +
      ' If anyone has chest pain, wheezing or breathlessness, see a doctor.',
  };
}
