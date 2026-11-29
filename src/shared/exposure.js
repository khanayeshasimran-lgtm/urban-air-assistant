// Household exposure model. Pure functions, no I/O: the same file runs in the browser (instant
// feedback) and on the server (to ground the AI in computed numbers).
//
// It is deliberately simple and transparent. Every constant below is a rule-of-thumb multiplier
// meant to show the *relative* size of choices, not to measure anyone's exact dose.

/** Rule of thumb (Berkeley Earth): a day at 22 µg/m³ of PM2.5 is about one cigarette. */
export const PM_PER_CIGARETTE = 22;

/** US AQI categories. `max` is the inclusive upper AQI bound; `color` is the badge colour (never the only signal). */
export const CATEGORIES = Object.freeze([
  { max: 50, name: 'Good', color: '#3aa655', advice: 'Air is clean today. Enjoy time outside and let fresh air in.' },
  {
    max: 100,
    name: 'Moderate',
    color: '#e5c100',
    advice: 'Fine for most people. Unusually sensitive people should go easy on long, hard effort outdoors.',
  },
  {
    max: 150,
    name: 'Unhealthy for sensitive groups',
    color: '#f08a24',
    advice: 'Children, older adults and anyone with heart or lung conditions should cut time outdoors.',
  },
  {
    max: 200,
    name: 'Unhealthy',
    color: '#d93f3f',
    advice: 'Everyone can feel it. Limit hard exercise outside and keep one clean-air room at home.',
  },
  {
    max: 300,
    name: 'Very unhealthy',
    color: '#8a3d9e',
    advice: 'Stay in as much as you can, wear an N95 if you must go out, and filter the air at home.',
  },
  {
    max: 500,
    name: 'Hazardous',
    color: '#6b1e2e',
    advice: 'Emergency conditions. Avoid going out, seal the home as well as you can and filter the air.',
  },
]);

// US EPA PM2.5 breakpoints (2024 revision): [aqiLow, aqiHigh, pmLow, pmHigh].
const BREAKPOINTS = [
  [0, 50, 0, 9.0],
  [51, 100, 9.1, 35.4],
  [101, 150, 35.5, 55.4],
  [151, 200, 55.5, 125.4],
  [201, 300, 125.5, 225.4],
  [301, 500, 225.5, 325.4],
];

const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, Number.isFinite(n) ? n : lo));

/** Converts a US AQI (0 to 500) into PM2.5 in µg/m³ by linear interpolation inside its band. */
export function pm25FromAqi(aqi) {
  const a = clamp(Math.round(aqi), 0, 500);
  const [aLo, aHi, pLo, pHi] = BREAKPOINTS.find((b) => a <= b[1]) ?? BREAKPOINTS.at(-1);
  return pLo + ((a - aLo) / (aHi - aLo)) * (pHi - pLo);
}

export const categoryFor = (aqi) => CATEGORIES.find((c) => aqi <= c.max) ?? CATEGORIES.at(-1);

// Multipliers applied to the outdoor concentration (1 = breathing street air).
const COMMUTE = { walk: 1, two_wheeler: 1.15, bus: 1.1, car: 0.6, metro: 0.5 };
const MASK = { none: 1, cloth: 0.85, n95: 0.4 }; // real-world fit, not lab filtration
const TIMING = { peak: 1.25, midday: 0.85 }; // smog is thickest at dawn and in the evening
const INFILTRATION = { open: 0.85, closed: 0.55 }; // share of outdoor PM that gets indoors
const COOKING_PM = { biomass: 45, lpg: 12, induction: 0 }; // µg/m³ added indoors, day average
const COOKING_VENTED_BY_OPEN_WINDOWS = 0.7;
const PURIFIER_ROOM_SHARE = 0.5; // share of indoor time spent in the purified room
const PURIFIER_REMOVAL = 0.75;

/** Time-weighted average PM2.5 (µg/m³) a household member breathes over 24 hours. */
export function dailyDose(p) {
  const ambient = pm25FromAqi(p.aqi);
  const out = clamp(p.outdoorHours, 0, 12);
  const outdoorConc = ambient * (p.peakHours ? TIMING.peak : TIMING.midday) * (COMMUTE[p.commute] ?? 1) * (MASK[p.mask] ?? 1);
  const cooking = (COOKING_PM[p.cooking] ?? 0) * (p.windows === 'open' ? COOKING_VENTED_BY_OPEN_WINDOWS : 1);
  const indoorRaw = ambient * (INFILTRATION[p.windows] ?? 1) + cooking;
  const indoorConc = indoorRaw * (p.purifier ? 1 - PURIFIER_ROOM_SHARE * PURIFIER_REMOVAL : 1);
  return (out * outdoorConc + (24 - out) * indoorConc) / 24;
}

// Each change says when it applies, how it alters the profile, and how to explain it.
const CHANGES = [
  {
    id: 'n95',
    applies: (p) => p.mask !== 'n95',
    apply: (p) => ({ ...p, mask: 'n95' }),
    title: 'Wear a snug N95 or KN95 outside',
    why: 'A well-sealed N95 filters most fine particles from the air you breathe on the road. Check that it seals around nose and cheeks.',
    bonus: 'it also blocks dust and pollen on every trip.',
  },
  {
    id: 'purifier',
    applies: (p) => !p.purifier,
    apply: (p) => ({ ...p, purifier: true }),
    title: 'Run a HEPA purifier in the room you use most',
    why: 'You spend most of the day indoors, and a HEPA unit strips fine particles out of that air.',
    bonus: 'a box fan with a MERV 13 filter taped to it is a low-cost stand-in.',
  },
  {
    id: 'windows',
    applies: (p) => p.windows === 'open',
    apply: (p) => ({ ...p, windows: 'closed' }),
    title: 'Keep windows closed on smoggy days',
    why: 'Closed windows keep much of the outdoor smog out of the rooms where you spend most of your day.',
    bonus: 'draught strips on gaps are cheap and also keep winter heat in.',
  },
  {
    id: 'cook_lpg',
    applies: (p) => p.cooking === 'biomass',
    apply: (p) => ({ ...p, cooking: 'lpg' }),
    title: 'Cook on LPG instead of wood, dung or coal',
    why: 'Burning solid fuel fills the home with fine smoke and adds to the smog outside.',
    bonus: 'it saves hours of collecting fuel and protects lungs all year.',
  },
  {
    id: 'cook_induction',
    applies: (p) => p.cooking === 'lpg',
    apply: (p) => ({ ...p, cooking: 'induction' }),
    title: 'Cook on induction or electric where you can',
    why: 'Induction makes no combustion smoke at all, so the kitchen stops adding particles to your home.',
    bonus: 'it also cuts kitchen heat and the risk of gas leaks.',
  },
  {
    id: 'midday',
    applies: (p) => p.peakHours,
    apply: (p) => ({ ...p, peakHours: false }),
    title: 'Move your time outside to midday',
    why: 'Smog is usually thickest at dawn and in the evening, so midday trips breathe cleaner air.',
    bonus: 'midday sun also keeps you warmer in winter.',
  },
  {
    id: 'transit',
    applies: (p) => ['two_wheeler', 'bus', 'car'].includes(p.commute),
    apply: (p) => ({ ...p, commute: 'metro' }),
    title: 'Take the metro or train for longer trips',
    why: 'Enclosed trains keep you out of roadside exhaust, and fewer vehicles on the road means less smog for everyone.',
    bonus: 'it also saves fuel and parking costs and cuts CO\u2082.',
  },
  {
    id: 'hours',
    applies: (p) => p.outdoorHours >= 1,
    apply: (p) => ({ ...p, outdoorHours: p.outdoorHours - 1 }),
    title: 'Cut one hour of time outside',
    why: 'Every hour you are not outside is an hour in cleaner indoor air.',
    bonus: 'combining errands into one trip also saves fuel.',
  },
];

/**
 * Analyses a validated household profile.
 * @returns {{category:{name:string,advice:string}, baseline:{ambient:number,dose:number,cigarettes:number},
 *   withPlan:{dose:number,cigarettes:number}, actions:{id:string,title:string,why:string,bonus:string,savingPct:number}[],
 *   totalSavingPct:number}}
 */
export function analyse(profile) {
  const ambient = pm25FromAqi(profile.aqi);
  const baseDose = dailyDose(profile);
  const category = categoryFor(profile.aqi);
  const baseline = { ambient, dose: baseDose, cigarettes: baseDose / PM_PER_CIGARETTE };

  // In already-clean air there is nothing worth changing.
  if (profile.aqi <= 50 || baseDose <= 0) {
    return { category, baseline, withPlan: { dose: baseDose, cigarettes: baseline.cigarettes }, actions: [], totalSavingPct: 0 };
  }

  const saving = (before, after) => ((before - after) / before) * 100;
  const applicable = CHANGES.filter((c) => c.applies(profile));
  const actions = applicable
    .map((c) => ({ id: c.id, title: c.title, why: c.why, bonus: c.bonus, savingPct: saving(baseDose, dailyDose(c.apply(profile))) }))
    .filter((a) => a.savingPct >= 0.5)
    .sort((a, b) => b.savingPct - a.savingPct);

  const everything = actions.reduce((p, a) => CHANGES.find((c) => c.id === a.id).apply(p), profile);
  const planDose = dailyDose(everything);
  return {
    category,
    baseline,
    withPlan: { dose: planDose, cigarettes: planDose / PM_PER_CIGARETTE },
    actions,
    totalSavingPct: Math.max(0, saving(baseDose, planDose)),
  };
}
