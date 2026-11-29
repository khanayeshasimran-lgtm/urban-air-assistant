import { test } from 'node:test';
import assert from 'node:assert/strict';
import { distanceKm, shouldRefetch, MIN_INTERVAL_MS } from '../public/location.js';

test('distanceKm is accurate for known city pairs', () => {
  const delhi = { lat: 28.61, lon: 77.21 };
  const mumbai = { lat: 19.08, lon: 72.88 };
  const d = distanceKm(delhi, mumbai);
  assert.ok(d > 1130 && d < 1170, String(d));
  assert.equal(distanceKm(delhi, delhi), 0);
});

test('refetch on first fix, after moving, or when stale; not otherwise', () => {
  const here = { lat: 28.61, lon: 77.21 };
  const last = { ...here, at: 1_000_000 };
  assert.equal(shouldRefetch(null, here, 0), true);
  assert.equal(shouldRefetch(last, { lat: 28.612, lon: 77.212 }, 1_000_000 + 60_000), false);
  assert.equal(shouldRefetch(last, { lat: 28.65, lon: 77.21 }, 1_000_000 + 60_000), true);
  assert.equal(shouldRefetch(last, here, 1_000_000 + MIN_INTERVAL_MS), true);
});
