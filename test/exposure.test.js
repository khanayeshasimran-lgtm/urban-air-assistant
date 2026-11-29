import { test } from 'node:test';
import assert from 'node:assert/strict';
import { aqiToPm25, categoryFor, estimateExposure, analyse } from '../src/shared/exposure.js';

const base = { city: '', aqi: 250, outdoorHours: 3, commute: 'two_wheeler', peakHours: true, mask: 'none', windows: 'open', purifier: false, cooking: 'biomass', kids: false, elderly: false, respiratory: false, pregnant: false };

test('aqiToPm25 matches EPA breakpoints', () => {
  assert.equal(aqiToPm25(0), 0);
  assert.equal(aqiToPm25(50), 9);
  assert.equal(aqiToPm25(100), 35.4);
  assert.equal(aqiToPm25(500), 325.4);
});

test('aqiToPm25 is monotonic and clamps out-of-range input', () => {
  let prev = -1;
  for (let a = 0; a <= 500; a += 5) {
    const v = aqiToPm25(a);
    assert.ok(v >= prev);
    prev = v;
  }
  assert.equal(aqiToPm25(9999), aqiToPm25(500));
  assert.equal(aqiToPm25(-10), 0);
});

test('categoryFor maps boundaries', () => {
  assert.equal(categoryFor(50).name, 'Good');
  assert.equal(categoryFor(51).name, 'Moderate');
  assert.equal(categoryFor(301).name, 'Hazardous');
});

test('higher AQI means higher exposure', () => {
  assert.ok(estimateExposure({ ...base, aqi: 300 }).average > estimateExposure({ ...base, aqi: 100 }).average);
});

test('protective choices reduce exposure', () => {
  const b = estimateExposure(base).average;
  assert.ok(estimateExposure({ ...base, purifier: true }).average < b);
  assert.ok(estimateExposure({ ...base, mask: 'n95' }).average < b);
  assert.ok(estimateExposure({ ...base, cooking: 'induction' }).average < b);
  assert.ok(estimateExposure({ ...base, commute: 'metro' }).average < b);
});

test('analyse ranks actions by saving and the plan never exceeds baseline', () => {
  const a = analyse(base);
  assert.ok(a.actions.length >= 4);
  for (let i = 1; i < a.actions.length; i++) assert.ok(a.actions[i - 1].savingPct >= a.actions[i].savingPct);
  assert.ok(a.withPlan.average < a.baseline.average);
  assert.ok(a.totalSavingPct > 0 && a.totalSavingPct < 100);
});

test('analyse offers nothing redundant for a fully protected household', () => {
  const best = { ...base, commute: 'metro', mask: 'n95', windows: 'closed', purifier: true, cooking: 'induction', peakHours: false, outdoorHours: 1 };
  const a = analyse(best);
  assert.equal(a.actions.length, 0);
});

test('zero outdoor hours never divides by zero', () => {
  const a = analyse({ ...base, outdoorHours: 0, aqi: 0 });
  assert.ok(Number.isFinite(a.totalSavingPct));
});
