// xAI (Grok) client. The xAI API is OpenAI-compatible, so plain fetch is enough:
// no SDK means one less dependency to audit.

const DEFAULT_BASE_URL = 'https://api.x.ai/v1';
const RETRYABLE = new Set([429, 500, 502, 503, 504]);
const RETRY_DELAY_MS = 400;

const failure = (name, message, status) => Object.assign(new Error(message), { name, status });
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Thin wrapper so the rest of the app depends on one small interface and tests can stub it. */
export function createLlm({ apiKey, model, timeoutMs, baseUrl = DEFAULT_BASE_URL, fetchImpl = fetch }) {
  if (!apiKey) return null;
  const url = `${baseUrl.replace(/\/+$/, '')}/chat/completions`;

  async function callOnce(body) {
    const res = await fetchImpl(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });
    // Error messages carry only the status code: never the key, request or response body.
    if (!res.ok) throw failure('LlmHttpError', `LLM request failed with HTTP ${res.status}`, res.status);
    const data = await res.json();
    const text = data?.choices?.[0]?.message?.content;
    if (typeof text !== 'string' || !text.trim()) throw failure('LlmResponseError', 'LLM returned no text');
    return text;
  }

  return {
    async complete({ system, user, maxTokens }) {
      const body = {
        model,
        max_tokens: maxTokens,
        temperature: 0.4,
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: user },
        ],
      };
      try {
        return await callOnce(body);
      } catch (err) {
        if (!RETRYABLE.has(err.status)) throw err;
        await sleep(RETRY_DELAY_MS);
        return callOnce(body); // one retry only
      }
    },
  };
}