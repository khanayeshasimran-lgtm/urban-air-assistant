import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadConfig } from '../src/config.js';
import { createLlm } from '../src/llm.js';

test('defaults are safe: loopback host, no key required, xAI endpoint', () => {
  const c = loadConfig({});
  assert.equal(c.host, '127.0.0.1');
  assert.equal(c.apiKey, undefined);
  assert.equal(c.port, 3000);
  assert.equal(c.baseUrl, 'https://api.x.ai/v1');
});

test('rejects invalid configuration without echoing values', () => {
  assert.throws(() => loadConfig({ PORT: 'abc', XAI_API_KEY: 'xai-secret' }), (e) => /PORT/.test(e.message) && !/xai-secret/.test(e.message));
});

test('refuses a non-https API base URL', () => {
  assert.throws(() => loadConfig({ XAI_BASE_URL: 'http://evil.example/v1' }), /XAI_BASE_URL/);
});

test('no API key means no LLM client', () => {
  assert.equal(createLlm({ apiKey: undefined, model: 'm', timeoutMs: 1000 }), null);
});