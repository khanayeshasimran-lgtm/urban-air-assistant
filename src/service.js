import { analyse } from './shared/exposure.js';
import { buildPlanPrompt, buildAskPrompt } from './prompt.js';
import { narrativeSchema } from './schema.js';
import { fallbackNarrative, fallbackAnswer } from './fallback.js';
import { describeError } from './llm.js';

// Orchestrates one AI call. Model output is never trusted: plans are parsed and validated against a
// strict schema, answers are cleaned and bounded, and any failure drops back to deterministic guidance
// so the product keeps working. Errors are logged by class name and HTTP status only (no bodies, no keys, no PII).

const MAX_ANSWER_CHARS = 1200;
// eslint-disable-next-line no-control-regex
const CONTROL_CHARS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g;

/** Pulls a JSON object out of a model reply, tolerating markdown fences and stray prose. */
export function parseJsonObject(text) {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start === -1 || end <= start) throw new SyntaxError('no JSON object');
  return JSON.parse(text.slice(start, end + 1));
}

/** Removes tags until nothing changes, so nested input like "<<b>b>" cannot rebuild one. */
function stripTags(text) {
  let current = text;
  let previous;
  do {
    previous = current;
    current = current.replace(/<[^>]*>/g, '');
  } while (current !== previous);
  return current;
}

export function cleanAnswer(text) {
  const out = stripTags(String(text).replace(CONTROL_CHARS, '')).replace(/[<>]/g, '').trim().slice(0, MAX_ANSWER_CHARS);
  if (!out) throw new Error('empty answer');
  return out;
}

export function createService({ llm = null, log = () => {} } = {}) {
  const provider = llm?.label ?? 'AI';

  async function createPlan({ profile, signal }) {
    const analysis = analyse(profile);
    if (llm) {
      try {
        const prompt = buildPlanPrompt(profile, analysis);
        const raw = await llm.complete({ ...prompt, signal });
        const narrative = narrativeSchema.parse(parseJsonObject(raw));
        return { source: 'ai', provider, narrative };
      } catch (err) {
        log(`plan: falling back (${describeError(err)})`);
      }
    }
    return { source: 'fallback', narrative: fallbackNarrative(profile, analysis) };
  }

  async function answerQuestion({ profile, question, signal }) {
    const analysis = analyse(profile);
    if (llm) {
      try {
        const prompt = buildAskPrompt(profile, analysis, question);
        const answer = cleanAnswer(await llm.complete({ ...prompt, signal }));
        return { source: 'ai', provider, answer };
      } catch (err) {
        log(`ask: falling back (${describeError(err)})`);
      }
    }
    return { source: 'fallback', answer: fallbackAnswer(profile, analysis, question) };
  }

  return { createPlan, answerQuestion };
}
