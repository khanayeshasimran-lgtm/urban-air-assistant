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
  assert.deepEqual(body.messages.map((m) => m.role), ['system', 'user']);
});

test('honours a custom base URL and trims trailing slashes', async () => {
  const calls = [];
  const llm = createLlm({ apiKey: 'k', model: 'm', timeoutMs: 1000, baseUrl: 'https://proxy.example/v1//', fetchImpl: async (u) => (calls.push(u), good) });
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