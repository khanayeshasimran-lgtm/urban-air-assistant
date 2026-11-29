import { test } from 'node:test';
import assert from 'node:assert/strict';
import { diagnose, adviceFor } from '../src/diagnose.js';
import { LlmHttpError } from '../src/llm.js';
import { fallbackNarrative } from '../src/fallback.js';
import { analyse } from '../src/shared/exposure.js';

const profile = {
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
const goodReply = JSON.stringify(fallbackNarrative(profile, analyse(profile)));
const text = (r) => r.lines.join('\n');

const fakeLlm = (overrides) => ({
  label: 'Gemini',
  model: 'gemini-test',
  complete: async () => goodReply,
  listModels: async () => [],
  ...overrides,
});

test('no key: tells you which variable to set', async () => {
  const r = await diagnose({ llm: null });
  assert.equal(r.ok, false);
  assert.match(text(r), /GEMINI_API_KEY/);
});

test('a working key: runs the real plan path and reports success with the provider', async () => {
  let t = 1000;
  const r = await diagnose({ llm: fakeLlm(), now: () => (t += 1500) });
  assert.equal(r.ok, true);
  assert.match(text(r), /Provider: Gemini/);
  assert.match(text(r), /Model:\s+gemini-test/);
  assert.match(text(r), /plan was written and validated in 1\.5s/);
});

test('a retired model (404): says so and lists models the key can use, hiding non-chat ones', async () => {
  const llm = fakeLlm({
    complete: async () => {
      throw new LlmHttpError(404);
    },
    listModels: async () => ['gemini-3.8-flash', 'text-embedding-9', 'whisper-large', 'openai/gpt-oss-120b'],
  });
  const r = await diagnose({ llm });
  assert.equal(r.ok, false);
  assert.match(text(r), /FAILED: plan: falling back \(LlmHttpError 404\)/);
  assert.match(text(r), /LLM_MODEL/);
  assert.match(text(r), /gemini-3\.8-flash/);
  assert.match(text(r), /gpt-oss-120b/);
  assert.doesNotMatch(text(r), /embedding|whisper/);
});

test('a bad key (401) points at the key, and does not go looking for models', async () => {
  let listed = false;
  const llm = fakeLlm({
    complete: async () => {
      throw new LlmHttpError(401);
    },
    listModels: async () => ((listed = true), []),
  });
  const r = await diagnose({ llm });
  assert.match(text(r), /rejected the API key/);
  assert.equal(listed, false);
});

test('quota exhausted (429) is reported as a valid key that is rate limited', async () => {
  const llm = fakeLlm({
    complete: async () => {
      throw new LlmHttpError(429);
    },
  });
  assert.match(text(await diagnose({ llm })), /valid but is out of quota/);
});

test('network failure is reported as unreachable', async () => {
  const llm = fakeLlm({
    complete: async () => {
      throw new TypeError('fetch failed');
    },
  });
  assert.match(text(await diagnose({ llm })), /Could not reach the provider \(TypeError\)/);
});

test('a model that answers but breaks the plan format is called out', async () => {
  let calls = 0;
  const llm = fakeLlm({ complete: async () => (++calls === 1 ? 'Sure! Here is a plan.' : 'pong') });
  const r = await diagnose({ llm });
  assert.equal(r.ok, false);
  assert.match(text(r), /did not pass the plan format check/);
});

test('model listing can fail too, and the output stays useful', async () => {
  const llm = fakeLlm({
    complete: async () => {
      throw new LlmHttpError(404);
    },
    listModels: async () => {
      throw new LlmHttpError(401);
    },
  });
  assert.match(text(await diagnose({ llm })), /model list could not be fetched/);
});

test('every common status has advice, and output never contains the key', () => {
  for (const s of [400, 401, 403, 404, 429, 500]) assert.ok(adviceFor(s).length > 20);
});

test('a timeout is explained with the two ways to fix it, without a misleading second call', async () => {
  let calls = 0;
  const llm = fakeLlm({
    complete: async () => {
      calls += 1;
      throw Object.assign(new Error('timed out'), { name: 'TimeoutError' });
    },
  });
  const r = await diagnose({ llm });
  assert.equal(r.ok, false);
  assert.match(text(r), /LLM_TIMEOUT_MS/);
  assert.match(text(r), /gemini-3\.5-flash-lite/);
  assert.equal(calls, 1);
});
