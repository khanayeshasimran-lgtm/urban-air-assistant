import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findWindows, formatHour } from '../src/shared/forecast.js';

// Typical winter day: thick smog at dawn and evening, cleaner mid-afternoon.
const day = Array.from({ length: 24 }, (_, hour) => ({
  hour,
  aqi: [330, 320, 310, 300, 300, 310, 340, 360, 330, 280, 240, 210, 190, 170, 160, 170, 200, 260, 320, 350, 340, 330, 330, 330][hour],
}));

test('finds the cleanest and worst two-hour windows of the waking day', () => {
  const w = findWindows(day);
  assert.deepEqual([w.bestStart, w.bestEnd], [13, 15]); // ties go to the earlier window
  assert.equal(w.bestAqi, 165);
  assert.deepEqual([w.worstStart, w.worstEnd], [6, 8]);
  assert.equal(w.worstAqi, 350);
});

test('ignores night hours even if they are cleanest', () => {
  const w = findWindows(Array.from({ length: 24 }, (_, hour) => ({ hour, aqi: hour < 5 ? 10 : 200 })));
  assert.ok(w.bestStart >= 6);
});

test('returns null when there is not enough data', () => {
  assert.equal(findWindows([]), null);
  assert.equal(findWindows([{ hour: 7, aqi: 100 }]), null);
});

test('tolerates gaps by skipping incomplete windows', () => {
  const sparse = day.filter((h) => h.hour !== 14);
  const w = findWindows(sparse);
  assert.ok(w && w.bestStart !== 13 && w.bestStart !== 14);
});

test('formatHour pads and wraps', () => {
  assert.equal(formatHour(7), '07:00');
  assert.equal(formatHour(24), '00:00');
});
