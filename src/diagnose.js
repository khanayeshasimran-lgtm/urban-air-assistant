import { createService } from './service.js';
import { describeError, LlmHttpError } from './llm.js';

// Self-test behind `npm run check:ai`. It runs the same path a visitor's click takes (prompt, model call,
// JSON parse, schema validation) so "works here" means "works in the app", and it turns the usual
// failures (bad key, retired model, exhausted quota) into one actionable sentence.

const SAMPLE_PROFILE = {
  city: 'Delhi',
  aqi: 280,
  outdoorHours: 3,
  commute: 'two_wheeler',
  peakHours: true,
  mask: 'none',
  windows: 'open',
  purifier: false,
  cooking: 'lpg',
  kids: true,
  elderly: false,
  respiratory: false,
  pregnant: false,
  language: 'en',
};

const CHAT_LIKE = /flash|pro|grok|llama|gpt-oss|qwen|gemma|mixtral|mistral/i;
const NOT_CHAT = /embed|whisper|tts|image|vision|audio|guard|imagen|veo|live|robotics/i;

/** One sentence that says what to do about an HTTP status. */
export function adviceFor(status) {
  switch (status) {
    case 400:
      return 'The provider rejected the request. The model name is probably wrong or retired: pick one from the list below and set LLM_MODEL.';
    case 401:
    case 403:
      return 'The provider rejected the API key. Copy it again without spaces or quotes, or create a new one.';
    case 404:
      return 'The model was not found for this key (it may have been retired). Pick one from the list below and set LLM_MODEL.';
    case 429:
      return 'The key is valid but is out of quota or rate limited. Wait a minute, or check the usage limits for this key.';
    default:
      return 'The provider had a problem. Try again in a minute.';
  }
}

/**
 * @param {{llm: import("./llm.js").Llm | null, now?: () => number}} deps
 * @returns {Promise<{ok: boolean, lines: string[]}>} lines are ready to print
 */
export async function diagnose({ llm, now = Date.now }) {
  if (!llm) {
    return {
      ok: false,
      lines: ['No API key found. Add GEMINI_API_KEY (or GROQ_API_KEY / XAI_API_KEY) to your .env file, then run this again.'],
    };
  }
  const lines = [`Provider: ${llm.label}`, `Model:    ${llm.model}`];
  const problems = [];
  const started = now();
  const { createPlan } = createService({ llm, log: (m) => problems.push(m) });
  const result = await createPlan({ profile: SAMPLE_PROFILE });
  if (result.source === 'ai') {
    lines.push(`OK: a plan was written and validated in ${((now() - started) / 1000).toFixed(1)}s. The app will use ${llm.label}.`);
    return { ok: true, lines };
  }

  lines.push(`FAILED: ${problems.at(-1) ?? 'the model reply could not be used'}`);
  if (problems.some((m) => m.includes('TimeoutError'))) {
    lines.push(
      `The model did not answer within the time limit. Raise LLM_TIMEOUT_MS (for example 45000) in .env, or pick a faster model (Gemini: LLM_MODEL=gemini-3.5-flash-lite).`,
    );
    return { ok: false, lines };
  }
  // Re-run the bare model call once to learn the real status, since the service hides it by design.
  try {
    await llm.complete({ system: 'Reply with one word.', user: 'ping', maxTokens: 200 });
    lines.push('The model answers, but its reply did not pass the plan format check. Try a larger model via LLM_MODEL.');
  } catch (err) {
    lines.push(
      err instanceof LlmHttpError
        ? adviceFor(err.status)
        : `Could not reach the provider (${describeError(err)}). Check your internet connection.`,
    );
    if (err instanceof LlmHttpError && [400, 404].includes(err.status)) {
      try {
        const ids = (await llm.listModels()).filter((id) => CHAT_LIKE.test(id) && !NOT_CHAT.test(id)).slice(0, 12);
        if (ids.length) lines.push('Models your key can use:', ...ids.map((id) => `  ${id}`));
      } catch {
        lines.push('(The model list could not be fetched either, so the key itself may be the problem.)');
      }
    }
  }
  return { ok: false, lines };
}
