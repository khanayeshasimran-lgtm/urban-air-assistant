// Calls to this app's own API (the browser never contacts third parties directly).

const REQUEST_TIMEOUT_MS = 25_000;

/** User-facing message for a failed response, preferring the server's first validation detail. */
function messageFor(res, data) {
  if (res.status === 429) return 'Too many requests. Please wait a minute and try again.';
  return data.details?.[0] ?? data.error ?? 'Request failed';
}

/**
 * POSTs JSON and returns the parsed reply. Aborts after 25 s, or sooner if `signal` fires.
 * @throws {Error} with a message that is safe to show to people
 */
export async function post(path, body, signal) {
  const ctrl = new AbortController();
  signal?.addEventListener('abort', () => ctrl.abort(), { once: true });
  const timer = setTimeout(() => ctrl.abort(), REQUEST_TIMEOUT_MS);
  try {
    const res = await fetch(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: ctrl.signal,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(messageFor(res, data));
    return data;
  } finally {
    clearTimeout(timer);
  }
}

/** Whether an AI model is connected on the server. Resolves to null if the server cannot be reached. */
export async function getStatus() {
  try {
    const res = await fetch('/api/status');
    return res.ok ? await res.json() : null;
  } catch {
    return null;
  }
}
