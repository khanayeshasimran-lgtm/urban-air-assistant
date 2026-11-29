import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyse, categoryFor, dailyDose, pm25FromAqi, CATEGORIES, PM_PER_CIGARETTE } from '../src/shared/exposure.js';
import { profileSchema } from '../src/schema.js';

const base = {
  city: '',
  aqi: 250,
  outdoorHours: 3,
  commute: 'two_wheeler',
  peakHours: true,
  mask: 'none',
  windows: 'open',
  purifier: false,
  cooking: 'biomass',
  kids: false,
  elderly: false,
  respiratory: false,
  pregnant: false,
};

test('AQI to PM2.5 hits the EPA breakpoints and is monotonic', () => {
  assert.equal(pm25FromAqi(0), 0);
  assert.equal(pm25FromAqi(50), 9);
  assert.equal(pm25FromAqi(100), 35.4);
  assert.equal(pm25FromAqi(150), 55.4);
  assert.equal(pm25FromAqi(200), 125.4);
  assert.equal(pm25FromAqi(300), 225.4);
  let prev = -1;
  for (let a = 0; a <= 500; a++) {
    const v = pm25FromAqi(a);
    assert.ok(v >= prev, `AQI ${a} went backwards`);
    prev = v;
  }
});

test('AQI to PM2.5 tolerates garbage without returning NaN', () => {
  for (const bad of [NaN, -50, 9999, Infinity, undefined]) assert.ok(Number.isFinite(pm25FromAqi(bad)), String(bad));
});

test('categories cover the whole scale in order', () => {
  assert.equal(categoryFor(0).name, 'Good');
  assert.equal(categoryFor(50).name, 'Good');
  assert.equal(categoryFor(51).name, 'Moderate');
  assert.equal(categoryFor(500).name, 'Hazardous');
  assert.deepEqual(
    CATEGORIES.map((c) => c.max),
    [50, 100, 150, 200, 300, 500],
  );
});

test('dose rises with AQI and falls with every protective choice', () => {
  const d = dailyDose(base);
  assert.ok(dailyDose({ ...base, aqi: 350 }) > d);
  for (const patch of [
    { mask: 'n95' },
    { purifier: true },
    { windows: 'closed' },
    { cooking: 'lpg' },
    { peakHours: false },
    { commute: 'metro' },
    { outdoorHours: 2 },
  ]) {
    assert.ok(dailyDose({ ...base, ...patch }) < d, JSON.stringify(patch));
  }
});

test('a better mask beats a worse one, and cooking fuel ranks biomass > lpg > induction', () => {
  const dose = (patch) => dailyDose({ ...base, ...patch });
  assert.ok(dose({ mask: 'n95' }) < dose({ mask: 'cloth' }));
  assert.ok(dose({ mask: 'cloth' }) < dose({ mask: 'none' }));
  assert.ok(dose({ cooking: 'induction' }) < dose({ cooking: 'lpg' }));
  assert.ok(dose({ cooking: 'lpg' }) < dose({ cooking: 'biomass' }));
});

test('actions are ranked by saving, positive, and only offer changes not already made', () => {
  const a = analyse(base);
  assert.ok(a.actions.length >= 5);
  for (let i = 1; i < a.actions.length; i++) assert.ok(a.actions[i - 1].savingPct >= a.actions[i].savingPct);
  assert.ok(a.actions.every((x) => x.savingPct > 0 && x.title && x.why && x.bonus));
  const done = analyse({
    ...base,
    mask: 'n95',
    purifier: true,
    windows: 'closed',
    cooking: 'induction',
    peakHours: false,
    commute: 'metro',
    outdoorHours: 0,
  });
  assert.deepEqual(done.actions, []);
  assert.equal(done.totalSavingPct, 0);
});

test('applying everything saves more than any single step but less than 100%, and is not a naive sum', () => {
  const a = analyse(base);
  assert.ok(a.totalSavingPct > a.actions[0].savingPct);
  assert.ok(a.totalSavingPct < 100);
  assert.ok(a.withPlan.cigarettes < a.baseline.cigarettes);
  const sum = a.actions.reduce((t, x) => t + x.savingPct, 0);
  assert.ok(a.totalSavingPct < sum + 1e-9, 'combined effect should compound, not add');
});

test('cigarette equivalents use the 22 ug/m3 rule of thumb', () => {
  const a = analyse(base);
  assert.equal(PM_PER_CIGARETTE, 22);
  assert.ok(Math.abs(a.baseline.cigarettes - a.baseline.dose / 22) < 1e-12);
});

test('clean air produces no busywork', () => {
  const a = analyse({ ...base, aqi: 30 });
  assert.deepEqual(a.actions, []);
  assert.equal(a.category.name, 'Good');
});

test('every valid profile yields finite numbers (fuzz)', () => {
  const pick = (xs, i) => xs[i % xs.length];
  for (let i = 0; i < 400; i++) {
    const p = profileSchema.parse({
      aqi: (i * 37) % 501,
      outdoorHours: ((i * 7) % 25) / 2,
      commute: pick(['walk', 'two_wheeler', 'bus', 'car', 'metro'], i),
      peakHours: i % 2 === 0,
      mask: pick(['none', 'cloth', 'n95'], i + 1),
      windows: pick(['open', 'closed'], i + 2),
      purifier: i % 3 === 0,
      cooking: pick(['biomass', 'lpg', 'induction'], i + 3),
    });
    const a = analyse(p);
    for (const n of [
      a.baseline.ambient,
      a.baseline.dose,
      a.baseline.cigarettes,
      a.withPlan.cigarettes,
      a.totalSavingPct,
      ...a.actions.map((x) => x.savingPct),
    ]) {
      assert.ok(Number.isFinite(n) && n >= 0, JSON.stringify(p));
    }
    assert.ok(a.withPlan.cigarettes <= a.baseline.cigarettes + 1e-9);
  }
});
