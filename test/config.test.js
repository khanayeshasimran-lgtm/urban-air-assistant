import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadConfig } from '../src/config.js';
import { createLlm } from '../src/llm.js';

test('defaults are safe: loopback host, no key required', () => {
  const c = loadConfig({});
  assert.equal(c.host, '127.0.0.1');
  assert.equal(c.apiKey, undefined);
  assert.equal(c.port, 3000);
});

test('rejects invalid configuration without echoing values', () => {
  assert.throws(() => loadConfig({ PORT: 'abc', ANTHROPIC_API_KEY: 'sk-secret' }), (e) => /PORT/.test(e.message) && !/sk-secret/.test(e.message));
});

test('no API key means no LLM client', () => {
  assert.equal(createLlm({ apiKey: undefined, model: 'm', timeoutMs: 1000 }), null);
});
