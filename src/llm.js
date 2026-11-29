// Minimal client for OpenAI-compatible chat completion APIs (Gemini, Groq, xAI Grok). No SDK, no extra
// dependency. Errors never include the API key or the provider's response body.

export class LlmHttpError extends Error {
  constructor(status) {
    super(`LLM request failed with HTTP ${status}`);
    this.name = 'LlmHttpError';
    this.status = status;
  }
}

export class LlmResponseError extends Error {
  constructor() {
    super('LLM returned an empty or malformed response');
    this.name = 'LlmResponseError';
  }
}

const RETRYABLE = new Set([429, 500, 502, 503, 504]);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Short, key-free description of a failure for logs: class name plus HTTP status when there is one. */
export const describeError = (err) => (err?.status ? `${err.name} ${err.status}` : (err?.name ?? 'error'));

/**
 * @typedef {object} Llm
 * @property {string} label provider name shown to people, for example "Gemini"
 * @property {string} model model id in use
 * @property {(req: {system: string, user: string, maxTokens: number, signal?: AbortSignal}) => Promise<string>} complete
 * @property {() => Promise<string[]>} listModels ids this key can use (for diagnostics)
 */

/**
 * @returns {Llm | null} null when no API key is configured, so callers fall back to built-in guidance.
 */
export function createLlm({
  apiKey,
  model,
  timeoutMs = 20000,
  baseUrl = 'https://api.x.ai/v1',
  label = 'AI',
  temperature, // optional: left out of the request when undefined, so the provider's own default applies
  extraBody = {},
  fetchImpl = fetch,
  retryDelayMs = 300,
} = {}) {
  if (!apiKey) return null;
  const root = baseUrl.replace(/\/+$/, '');
  const endpoint = `${root}/chat/completions`;
  const auth = { Authorization: `Bearer ${apiKey}` };

  async function attempt({ system, user, maxTokens, signal }) {
    const timeout = AbortSignal.timeout(timeoutMs);
    const res = await fetchImpl(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...auth },
      body: JSON.stringify({
        model,
        max_tokens: maxTokens,
        temperature,
        ...extraBody,
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: user },
        ],
      }),
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    });
    if (!res.ok) throw new LlmHttpError(res.status);
    const text = (await res.json())?.choices?.[0]?.message?.content;
    if (typeof text !== 'string' || !text.trim()) throw new LlmResponseError();
    return text;
  }

  return {
    label,
    model,
    async complete(req) {
      try {
        return await attempt(req);
      } catch (err) {
        // One retry for rate limits and server errors only. Auth errors, bad requests and
        // network failures surface immediately so the caller can fall back.
        if (err instanceof LlmHttpError && RETRYABLE.has(err.status) && !req.signal?.aborted) {
          await sleep(retryDelayMs);
          return attempt(req);
        }
        throw err;
      }
    },
    async listModels() {
      const res = await fetchImpl(`${root}/models`, { headers: auth, signal: AbortSignal.timeout(timeoutMs) });
      if (!res.ok) throw new LlmHttpError(res.status);
      const data = (await res.json())?.data;
      return Array.isArray(data) ? data.map((m) => String(m?.id ?? '').replace(/^models\//, '')).filter(Boolean) : [];
    },
  };
}
