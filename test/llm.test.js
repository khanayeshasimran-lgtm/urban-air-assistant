import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createLlm } from '../src/llm.js';

const reply = (status, body) => ({ ok: status >= 200 && status < 300, status, json: async () => body });
const good = reply(200, { choices: [{ message: { content: 'hello' } }] });
const req = { system: 'sys', user: 'usr', maxTokens: 50 };

function make(responses) {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, init });
    const next = responses.shift();
    if (next instanceof Error) throw next;
    return next;
  };
  return { calls, llm: createLlm({ apiKey: 'xai-test', model: 'grok-test', timeoutMs: 2000, fetchImpl }) };
}

test('sends an OpenAI-style request to the xAI endpoint with a bearer key', async () => {
  const { llm, calls } = make([good]);
  assert.equal(await llm.complete(req), 'hello');
  assert.equal(calls[0].url, 'https://api.x.ai/v1/chat/completions');
  assert.equal(calls[0].init.headers.Authorization, 'Bearer xai-test');
  const body = JSON.parse(calls[0].init.body);
  assert.equal(body.model, 'grok-test');
  assert.equal(body.max_tokens, 50);
  assert.deepEqual(
    body.messages.map((m) => m.role),
    ['system', 'user'],
  );
});

test('honours a custom base URL and trims trailing slashes', async () => {
  const calls = [];
  const llm = createLlm({
    apiKey: 'k',
    model: 'm',
    timeoutMs: 1000,
    baseUrl: 'https://proxy.example/v1//',
    fetchImpl: async (u) => (calls.push(u), good),
  });
  await llm.complete(req);
  assert.equal(calls[0], 'https://proxy.example/v1/chat/completions');
});

test('retries once on a transient error then succeeds', async () => {
  const { llm, calls } = make([reply(503, {}), good]);
  assert.equal(await llm.complete(req), 'hello');
  assert.equal(calls.length, 2);
});

test('gives up after one retry', async () => {
  const { llm, calls } = make([reply(429, {}), reply(429, {})]);
  await assert.rejects(llm.complete(req), { name: 'LlmHttpError', status: 429 });
  assert.equal(calls.length, 2);
});

test('does not retry auth errors, and the error never contains the key', async () => {
  const { llm, calls } = make([reply(401, { error: 'bad key xai-test' })]);
  await assert.rejects(llm.complete(req), (e) => e.status === 401 && !e.message.includes('xai-test'));
  assert.equal(calls.length, 1);
});

test('rejects empty or malformed responses', async () => {
  for (const body of [{}, { choices: [] }, { choices: [{ message: { content: '  ' } }] }, { choices: [{ message: {} }] }]) {
    const { llm } = make([reply(200, body)]);
    await assert.rejects(llm.complete(req), { name: 'LlmResponseError' });
  }
});

test('network failures propagate so the caller can fall back', async () => {
  const { llm } = make([new Error('socket hang up')]);
  await assert.rejects(llm.complete(req), /socket hang up/);
});
test('temperature is sent when set and left out entirely when undefined (Gemini default)', async () => {
  const bodyOf = async (temperature) => {
    const calls = [];
    const llm = createLlm({
      apiKey: 'k',
      model: 'm',
      temperature,
      fetchImpl: async (u, init) => (calls.push(JSON.parse(init.body)), good),
    });
    await llm.complete(req);
    return calls[0];
  };
  assert.equal((await bodyOf(0.4)).temperature, 0.4);
  assert.equal('temperature' in (await bodyOf(undefined)), false);
});

test('extra body options (reasoning effort) are merged into the request', async () => {
  const calls = [];
  const llm = createLlm({
    apiKey: 'k',
    model: 'm',
    extraBody: { reasoning_effort: 'low' },
    fetchImpl: async (u, init) => (calls.push(JSON.parse(init.body)), good),
  });
  await llm.complete(req);
  assert.equal(calls[0].reasoning_effort, 'low');
  assert.equal(calls[0].model, 'm');
});

test('exposes the model id for diagnostics', () => {
  assert.equal(createLlm({ apiKey: 'k', model: 'gemini-x', label: 'Gemini' }).model, 'gemini-x');
});

test('listModels returns ids, strips the "models/" prefix Gemini adds, and uses the same auth', async () => {
  const calls = [];
  const llm = createLlm({
    apiKey: 'k1',
    model: 'm',
    baseUrl: 'https://p.example/v1/',
    fetchImpl: async (u, init) => (calls.push({ u, init }), reply(200, { data: [{ id: 'models/gemini-a' }, { id: 'grok-b' }, {}] })),
  });
  assert.deepEqual(await llm.listModels(), ['gemini-a', 'grok-b']);
  assert.equal(calls[0].u, 'https://p.example/v1/models');
  assert.equal(calls[0].init.headers.Authorization, 'Bearer k1');
});

test('listModels fails cleanly on HTTP errors and on unexpected shapes', async () => {
  const bad = createLlm({ apiKey: 'k', model: 'm', fetchImpl: async () => reply(401, {}) });
  await assert.rejects(bad.listModels(), { name: 'LlmHttpError', status: 401 });
  const odd = createLlm({ apiKey: 'k', model: 'm', fetchImpl: async () => reply(200, { nope: true }) });
  assert.deepEqual(await odd.listModels(), []);
});

test('describeError names the class and the HTTP status but never a message body', async () => {
  const { describeError, LlmHttpError } = await import('../src/llm.js');
  assert.equal(describeError(new LlmHttpError(404)), 'LlmHttpError 404');
  assert.equal(describeError(new TypeError('secret-key-xyz')), 'TypeError');
  assert.equal(describeError(undefined), 'error');
});
