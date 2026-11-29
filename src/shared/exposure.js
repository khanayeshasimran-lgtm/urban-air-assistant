// Pure, dependency-free exposure model. Runs on the server (to ground the AI)
// and in the browser (for instant feedback). One source of truth for the numbers.

export const CIGARETTE_PM25 = 22; // ~22 ug/m3 PM2.5 over a day ~ 1 cigarette (Berkeley Earth rule of thumb)

// US EPA AQI breakpoints for PM2.5: [aqiLow, aqiHigh, concLow, concHigh]
const BREAKPOINTS = [
  [0, 50, 0, 9],
  [51, 100, 9.1, 35.4],
  [101, 150, 35.5, 55.4],
  [151, 200, 55.5, 125.4],
  [201, 300, 125.5, 225.4],
  [301, 500, 225.5, 325.4],
];

export const CATEGORIES = [
  { max: 50, name: 'Good', advice: 'Fine for normal routines.' },
  { max: 100, name: 'Moderate', advice: 'Unusually sensitive people should ease up on long outdoor effort.' },
  { max: 150, name: 'Unhealthy for sensitive groups', advice: 'Children, older adults and anyone with lung or heart conditions should limit time outside.' },
  { max: 200, name: 'Unhealthy', advice: 'Everyone may feel effects. Keep outdoor time short and light.' },
  { max: 300, name: 'Very unhealthy', advice: 'Stay in when you can. Postpone outdoor exercise and school sports.' },
  { max: 500, name: 'Hazardous', advice: 'Treat this as an emergency day: stay indoors with clean air and wear an N95 for any trip out.' },
];

export function categoryFor(aqi) {
  return CATEGORIES.find((c) => aqi <= c.max) ?? CATEGORIES.at(-1);
}

export function aqiToPm25(aqi) {
  const a = Math.min(Math.max(aqi, 0), 500);
  const [aLo, aHi, cLo, cHi] = BREAKPOINTS.find(([, hi]) => a <= hi);
  return cLo + ((a - aLo) / (aHi - aLo)) * (cHi - cLo);
}

const COMMUTE_FACTOR = { walk: 1, two_wheeler: 1.3, bus: 1, car: 0.6, metro: 0.7 };
const MASK_FACTOR = { none: 1, cloth: 0.8, n95: 0.4 };
const COOKING_SOURCE = { biomass: 35, lpg: 10, induction: 0 }; // indoor ug/m3 added during ~2h cooking
const COOKING_HOURS = 2;

/** Estimated 24h-average PM2.5 dose (ug/m3) for a household member. */
export function estimateExposure(p) {
  const ambient = aqiToPm25(p.aqi);
  const outdoorConc =
    ambient * COMMUTE_FACTOR[p.commute] * MASK_FACTOR[p.mask] * (p.peakHours ? 1 : 0.8);
  const infiltration = p.purifier ? 0.25 : p.windows === 'closed' ? 0.45 : 0.65;
  const cooking = COOKING_SOURCE[p.cooking] * COOKING_HOURS * (p.purifier ? 0.5 : 1);
  const dose = p.outdoorHours * outdoorConc + (24 - p.outdoorHours) * infiltration * ambient + cooking;
  const average = dose / 24;
  return { ambient, average, cigarettes: average / CIGARETTE_PM25 };
}

export const ACTIONS = [
  {
    id: 'purifier',
    title: 'Run a HEPA purifier in the room you use most',
    applies: (p) => !p.purifier,
    apply: (p) => ({ ...p, purifier: true }),
    why: 'You spend most of the day indoors, and smog seeps in through gaps. A purifier removes much of the fine dust that gets inside.',
    bonus: 'Low budget: a box fan taped to a furnace filter does a similar job for a fraction of the price.',
  },
  {
    id: 'windows',
    title: 'Keep windows shut, and air rooms only at the cleanest hour',
    applies: (p) => p.windows === 'open' && !p.purifier,
    apply: (p) => ({ ...p, windows: 'closed' }),
    why: 'Open windows let outdoor smog straight into rooms where you sleep and eat. Open for ten minutes around early afternoon if the air feels stuffy.',
    bonus: 'Draught sealing also cuts winter heating costs and emissions.',
  },
  {
    id: 'mask',
    title: 'Wear a snug N95 or KN95 whenever you are outside',
    applies: (p) => p.mask !== 'n95' && p.outdoorHours > 0,
    apply: (p) => ({ ...p, mask: 'n95' }),
    why: 'Cloth and surgical masks stop little fine dust. A well-fitted N95 blocks most of it, but only if it seals around nose and cheeks.',
    bonus: 'Keep a spare per person and replace when damp or hard to breathe through.',
  },
  {
    id: 'timing',
    title: 'Move walks, errands and exercise to midday',
    applies: (p) => p.peakHours && p.outdoorHours > 0,
    apply: (p) => ({ ...p, peakHours: false }),
    why: 'In winter, cold air traps smoke near the ground, so mornings and evenings are usually worst. Midday sun lifts the layer.',
    bonus: 'Check your hourly AQI forecast, since local patterns vary.',
  },
  {
    id: 'commute',
    title: 'Swap open-traffic trips for the metro, or a shared ride with windows shut',
    applies: (p) => ['two_wheeler', 'bus', 'car'].includes(p.commute),
    apply: (p) => ({ ...p, commute: 'metro' }),
    why: 'Riding in open traffic puts you beside exhaust. Enclosed transport lowers your dose, and every car left at home lowers the street\u2019s pollution.',
    bonus: 'Carpooling with one neighbour halves the cars on your route and the CO\u2082 from it.',
  },
  {
    id: 'cooking',
    title: 'Cook with cleaner fuel and extract the smoke',
    applies: (p) => p.cooking !== 'induction',
    apply: (p) => ({ ...p, cooking: p.cooking === 'biomass' ? 'lpg' : 'induction' }),
    why: 'Cooking smoke is a pollution source inside your own home, worst where children play and sleep. Cleaner fuel and extraction remove it at the source.',
    bonus: 'Where grid or rooftop solar power is available, induction is also the cleanest option for the neighbourhood.',
  },
  {
    id: 'outdoor_time',
    title: 'Trim outdoor time by one hour on bad days',
    applies: (p) => p.outdoorHours >= 2,
    apply: (p) => ({ ...p, outdoorHours: p.outdoorHours - 1 }),
    why: 'An hour outside breathes in far more than an hour indoors with windows shut. Swap it for indoor play or a home workout.',
    bonus: 'Fewer short car trips for outdoor activities also means less pollution for everyone.',
  },
];

/** Ranks applicable actions by the % of personal exposure each removes, and totals them. */
export function analyse(profile) {
  const baseline = estimateExposure(profile);
  const actions = ACTIONS.filter((a) => a.applies(profile))
    .map((a) => {
      const after = estimateExposure(a.apply(profile)).average;
      return { id: a.id, title: a.title, why: a.why, bonus: a.bonus, savingPct: ((baseline.average - after) / baseline.average) * 100 };
    })
    .filter((a) => a.savingPct >= 1)
    .sort((a, b) => b.savingPct - a.savingPct);

  let improved = profile;
  for (const a of actions) improved = ACTIONS.find((x) => x.id === a.id).apply(improved);
  const withPlan = estimateExposure(improved);
  const totalSavingPct = ((baseline.average - withPlan.average) / baseline.average) * 100;
  return { category: categoryFor(profile.aqi), baseline, withPlan, totalSavingPct, actions };
}
