// Finds the cleanest and dirtiest windows of the waking day from an hourly AQI series.
const FIRST_HOUR = 6;
const LAST_HOUR = 21;

/** @param {{hour:number, aqi:number}[]} hourly @param {number} span hours per window */
export function findWindows(hourly, span = 2) {
  const byHour = new Map(hourly.map((h) => [h.hour, h.aqi]));
  let best = null;
  let worst = null;
  for (let start = FIRST_HOUR; start + span - 1 <= LAST_HOUR; start++) {
    const values = [];
    for (let h = start; h < start + span; h++) if (byHour.has(h)) values.push(byHour.get(h));
    if (values.length !== span) continue;
    const avg = Math.round(values.reduce((a, b) => a + b, 0) / span);
    if (!best || avg < best.aqi) best = { start, aqi: avg };
    if (!worst || avg > worst.aqi) worst = { start, aqi: avg };
  }
  if (!best || !worst) return null;
  return { bestStart: best.start, bestEnd: best.start + span, bestAqi: best.aqi, worstStart: worst.start, worstEnd: worst.start + span, worstAqi: worst.aqi };
}

export const formatHour = (h) => `${String(h % 24).padStart(2, '0')}:00`;
