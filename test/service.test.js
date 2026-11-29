import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createService, parseJsonObject, cleanAnswer } from '../src/service.js';
import { fallbackNarrative, fallbackAnswer } from '../src/fallback.js';
import { narrativeSchema } from '../src/schema.js';
import { analyse } from '../src/shared/exposure.js';

const profile = {
  city: 'Hyderabad',
  aqi: 220,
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
};
const good = JSON.stringify(fallbackNarrative(profile, analyse(profile)));

test('parseJsonObject tolerates fences and chatter, and rejects non-JSON', () => {
  assert.deepEqual(parseJsonObject('```json\n{"a":1}\n```'), { a: 1 });
  assert.deepEqual(parseJsonObject('Sure! Here you go: {"a":{"b":2}} Hope that helps.'), { a: { b: 2 } });
  assert.throws(() => parseJsonObject('no json here'));
  assert.throws(() => parseJsonObject('{broken'));
});

test('cleanAnswer strips markup and control characters and bounds length', () => {
  assert.equal(cleanAnswer('  Hello <b>there</b>\u0007 '), 'Hello there');
  assert.doesNotMatch(cleanAnswer('1 < 2 and 3 > 2'), /[<>]/);
  assert.doesNotMatch(cleanAnswer('<<b>script>alert(1)<</b>/script>'), /[<>]/);
  assert.equal(cleanAnswer('x'.repeat(5000)).length, 1200);
  assert.throws(() => cleanAnswer('   '));
});

test('plan: valid model output is used and labelled with the provider', async () => {
  const svc = createService({ llm: { label: 'Grok', complete: async () => `\`\`\`json\n${good}\n\`\`\`` } });
  const r = await svc.createPlan({ profile });
  assert.equal(r.source, 'ai');
  assert.equal(r.provider, 'Grok');
  assert.ok(narrativeSchema.safeParse(r.narrative).success);
});

test('plan: markup smuggled into model output is rejected, not rendered', async () => {
  const evil = JSON.parse(good);
  evil.indoor[0] = 'Open <img src=x onerror=alert(1)> now';
  const logs = [];
  const svc = createService({ llm: { complete: async () => JSON.stringify(evil) }, log: (m) => logs.push(m) });
  const r = await svc.createPlan({ profile });
  assert.equal(r.source, 'fallback');
  assert.doesNotMatch(JSON.stringify(r), /onerror/);
  assert.ok(logs.length === 1 && !/onerror|img/.test(logs[0]), 'logs the class of failure only');
});

test('plan and ask pass the abort signal to the model', async () => {
  const seen = [];
  const svc = createService({ llm: { complete: async (req) => (seen.push(req.signal), req.maxTokens > 1500 ? good : 'ok answer') } });
  const ctrl = new AbortController();
  await svc.createPlan({ profile, signal: ctrl.signal });
  await svc.answerQuestion({ profile, question: 'Is it ok?', signal: ctrl.signal });
  assert.deepEqual(seen, [ctrl.signal, ctrl.signal]);
});

test('ask: empty or failing model falls back to a rule-based answer', async () => {
  for (const llm of [
    { complete: async () => '   ' },
    {
      complete: async () => {
        throw new Error('boom');
      },
    },
  ]) {
    const r = await createService({ llm }).answerQuestion({ profile, question: 'Can the kids play sports today?' });
    assert.equal(r.source, 'fallback');
    assert.match(r.answer, /indoors/i);
  }
});

test('fallback narrative always satisfies the same schema as model output', () => {
  for (let aqi = 0; aqi <= 500; aqi += 25) {
    for (const extra of [
      {},
      { kids: true, elderly: true },
      { mask: 'n95', purifier: true, windows: 'closed', cooking: 'induction', commute: 'metro', peakHours: false },
    ]) {
      for (const airWindow of [
        undefined,
        { bestStart: 13, bestEnd: 15, bestAqi: 130, worstStart: 19, worstEnd: 21, worstAqi: 240, day: 'tomorrow' },
      ]) {
        const p = { ...profile, aqi, ...extra, ...(airWindow ? { airWindow } : {}) };
        const r = narrativeSchema.safeParse(fallbackNarrative(p, analyse(p)));
        assert.ok(r.success, `${aqi} ${JSON.stringify(extra)}: ${r.error}`);
      }
    }
  }
});

test('fallback narrative says "tomorrow" when the window is for tomorrow', () => {
  const p = {
    ...profile,
    airWindow: { bestStart: 13, bestEnd: 15, bestAqi: 130, worstStart: 7, worstEnd: 9, worstAqi: 240, day: 'tomorrow' },
  };
  assert.match(JSON.stringify(fallbackNarrative(p, analyse(p)).daily), /tomorrow/);
});

test('fallback answers are on-topic for each theme and never empty', () => {
  const a = analyse(profile);
  const themes = {
    kids: 'Can children play outside?',
    exercise: 'Should I go for a run?',
    mask: 'Which mask should I wear?',
    purifier: 'Do I need a purifier?',
    windows: 'Should I open the windows?',
    cooking: 'Is my chulha a problem?',
    sleep: 'How do I sleep better tonight?',
    other: 'What should I do first?',
  };
  for (const [theme, q] of Object.entries(themes)) {
    const text = fallbackAnswer(profile, a, q);
    assert.ok(text.length > 40 && text.length < 600, theme);
    assert.match(text, /AQI 220/, theme);
  }
  assert.match(fallbackAnswer({ ...profile, aqi: 40 }, analyse({ ...profile, aqi: 40 }), 'Can the kids play outside?'), /fine/i);
});
