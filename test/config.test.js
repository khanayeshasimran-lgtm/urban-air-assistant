import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadConfig, PROVIDERS } from '../src/config.js';

test('no key means no provider call and sane defaults', () => {
  const c = loadConfig({});
  assert.equal(c.apiKey, undefined);
  assert.equal(c.port, 3000);
  assert.equal(c.host, '127.0.0.1');
  assert.equal(c.isProd, false);
});

test('an xAI key selects Grok with its default model and endpoint', () => {
  const c = loadConfig({ XAI_API_KEY: 'xai-abc' });
  assert.equal(c.provider, 'xai');
  assert.equal(c.providerLabel, 'Grok');
  assert.equal(c.baseUrl, PROVIDERS.xai.baseUrl);
  assert.equal(c.model, PROVIDERS.xai.model);
});

test('a Groq key (gsk_) is detected even when the old xAI settings are still in .env', () => {
  const c = loadConfig({ XAI_API_KEY: 'gsk_abc', XAI_BASE_URL: 'https://api.x.ai/v1', XAI_MODEL: 'grok-4-fast-non-reasoning' });
  assert.equal(c.provider, 'groq');
  assert.equal(c.baseUrl, 'https://api.groq.com/openai/v1');
  assert.equal(c.model, PROVIDERS.groq.model);
});

test('generic overrides win, and LLM_PROVIDER can force a provider', () => {
  const c = loadConfig({ LLM_API_KEY: 'whatever', LLM_PROVIDER: 'groq', LLM_MODEL: 'my-model', LLM_BASE_URL: 'https://proxy.example/v1' });
  assert.equal(c.provider, 'groq');
  assert.equal(c.model, 'my-model');
  assert.equal(c.baseUrl, 'https://proxy.example/v1');
});

test('xAI-specific overrides apply to xAI only', () => {
  const c = loadConfig({ XAI_API_KEY: 'xai-1', XAI_MODEL: 'grok-4.20' });
  assert.equal(c.model, 'grok-4.20');
});

test('rejects insecure endpoints and bad numbers without echoing values', () => {
  assert.throws(() => loadConfig({ LLM_BASE_URL: 'http://insecure.example' }), /LLM_BASE_URL/);
  assert.throws(
    () => loadConfig({ PORT: '99999' }),
    (e) => /PORT/.test(e.message) && !/99999/.test(e.message),
  );
  assert.throws(() => loadConfig({ LLM_PROVIDER: 'other' }), /LLM_PROVIDER/);
});

test('production flag and proxy depth', () => {
  const c = loadConfig({ NODE_ENV: 'production', TRUST_PROXY: '1' });
  assert.equal(c.isProd, true);
  assert.equal(c.trustProxy, 1);
});

test('GEMINI_API_KEY selects Gemini with its default model and endpoint', () => {
  const c = loadConfig({ GEMINI_API_KEY: 'whatever-format-the-key-has' });
  assert.equal(c.provider, 'gemini');
  assert.equal(c.providerLabel, 'Gemini');
  assert.equal(c.baseUrl, 'https://generativelanguage.googleapis.com/v1beta/openai');
  assert.equal(c.model, PROVIDERS.gemini.model);
  assert.equal(c.temperature, undefined, 'Gemini keeps its own default temperature');
});

test('Google key prefixes (AIza and the newer AQ.) are detected from a generic key', () => {
  assert.equal(loadConfig({ LLM_API_KEY: 'AIzaSyExample' }).provider, 'gemini');
  assert.equal(loadConfig({ XAI_API_KEY: 'AQ.Example' }).provider, 'gemini');
});

test('GROQ_API_KEY selects Groq even without the gsk_ prefix, with the current model and low reasoning effort', () => {
  const c = loadConfig({ GROQ_API_KEY: 'abc' });
  assert.equal(c.provider, 'groq');
  assert.equal(c.model, 'openai/gpt-oss-120b');
  assert.deepEqual(c.extraBody, { reasoning_effort: 'low' });
  assert.equal(c.temperature, 0.4);
});

test('reasoning options are not sent to models that do not take them', () => {
  assert.deepEqual(loadConfig({ GROQ_API_KEY: 'abc', LLM_MODEL: 'llama-3.1-8b-instant' }).extraBody, {});
  assert.deepEqual(loadConfig({ GEMINI_API_KEY: 'abc', LLM_MODEL: 'gemini-2.5-flash' }).extraBody, {});
  assert.deepEqual(loadConfig({ XAI_API_KEY: 'xai-1' }).extraBody, {});
});

test('no default model is one of the retired ones', () => {
  for (const p of Object.values(PROVIDERS)) assert.doesNotMatch(p.model, /llama-3\.3-70b-versatile/);
});

test('when several keys are present, the generic one wins, then Gemini, Groq and xAI', () => {
  assert.equal(loadConfig({ LLM_API_KEY: 'k', GEMINI_API_KEY: 'a', GROQ_API_KEY: 'b' }).apiKey, 'k');
  assert.equal(loadConfig({ GEMINI_API_KEY: 'a', GROQ_API_KEY: 'b', XAI_API_KEY: 'xai-c' }).provider, 'gemini');
  assert.equal(loadConfig({ GROQ_API_KEY: 'b', XAI_API_KEY: 'xai-c' }).provider, 'groq');
});

test('blank values in .env count as unset', () => {
  const c = loadConfig({ GEMINI_API_KEY: '', GROQ_API_KEY: '  ', XAI_API_KEY: '' });
  assert.equal(c.apiKey, undefined);
});

test('Gemini 3 models are asked for light thinking so plans arrive quickly', () => {
  assert.deepEqual(loadConfig({ GEMINI_API_KEY: 'abc' }).extraBody, { reasoning_effort: 'low' });
  assert.deepEqual(loadConfig({ GEMINI_API_KEY: 'abc', LLM_MODEL: 'gemini-3.5-flash-lite' }).extraBody, { reasoning_effort: 'low' });
});

test('the default model timeout is generous enough for a thinking model', () => {
  assert.equal(loadConfig({}).llmTimeoutMs, 30000);
});
