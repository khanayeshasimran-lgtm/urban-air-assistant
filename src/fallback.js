// Deterministic guidance used when no API key is set, or the model fails or returns invalid output.
// Keeps the product useful offline and makes the AI path non-critical.

const hh = (h) => `${String(h % 24).padStart(2, '0')}:00`;
const dayWord = (w) => (w?.day === 'tomorrow' ? ' tomorrow' : '');

export function fallbackNarrative(profile, analysis) {
  const w = profile.airWindow;
  const top = analysis.actions[0];
  const vulnerable = profile.kids || profile.elderly || profile.respiratory || profile.pregnant;
  const place = profile.city ? ` in ${profile.city}` : '';
  const summary =
    `Air${place} is ${analysis.category.name.toLowerCase()} today. ` +
    (top
      ? `Your biggest single win is to ${top.title.charAt(0).toLowerCase()}${top.title.slice(1)}, worth about ${Math.round(top.savingPct)}% less exposure.`
      : 'Your routine is already well protected, so focus on keeping it up.');
  return {
    summary,
    daily: [
      {
        when: 'Morning',
        action: w
          ? `Keep windows shut and stay in around ${hh(w.worstStart)} to ${hh(w.worstEnd)}${dayWord(w)}, when air near you is forecast to be worst (about AQI ${w.worstAqi}).`
          : 'Keep windows shut and check the hourly AQI before leaving.',
        impact: 'Smog is usually thickest at dawn, so staying sealed in avoids the worst of it.',
      },
      {
        when: 'Commute',
        action: profile.mask === 'n95' ? 'Keep your N95 snug on every trip.' : 'Wear a snug N95 or KN95 outside.',
        impact: 'A sealed N95 blocks most fine dust that cloth masks let through.',
      },
      {
        when: 'Midday',
        action: w
          ? `Do errands, walks and children\u2019s outdoor time between ${hh(w.bestStart)} and ${hh(w.bestEnd)}${dayWord(w)}, the cleanest window left (about AQI ${w.bestAqi}).`
          : 'Do errands, walks and children\u2019s outdoor time now, if you must go out.',
        impact: 'Midday air is often cleaner once the sun lifts the cold layer.',
      },
      {
        when: 'Evening',
        action: 'Cook with the exhaust on or a window cracked beside the stove.',
        impact: 'Removes cooking smoke where it starts, before it fills the home.',
      },
      {
        when: 'Night',
        action: 'Run the purifier or a DIY box-fan filter in the bedroom with the door closed.',
        impact: 'Cleaner air for the longest stretch you spend in one room.',
      },
    ],
    indoor: [
      'Wet-mop floors and wipe surfaces instead of dry sweeping, which lifts settled dust back into the air.',
      'Seal door and window gaps with draught strips to cut how much smog leaks in.',
      'Avoid incense, candles and mosquito coils on bad days; they add fine particles indoors.',
      vulnerable
        ? 'Pick one room as the cleanest-air room for children, older adults or anyone with breathing trouble, and keep it closed.'
        : 'Keep one room closed and filtered as a refuge on the worst days.',
    ],
    swaps: [
      'Use the metro, bus or a shared ride for longer trips: fewer vehicles means less exhaust and less CO\u2082.',
      'Move cooking toward induction where you can; it removes indoor combustion smoke entirely.',
      'Skip burning leaves or rubbish and report open burning locally; it is a major winter smog source.',
    ],
    community: [
      'Start a building or street group to share one bulk purchase of purifiers or filters and cut the cost per home.',
      'Ask your school to move outdoor sports indoors whenever AQI is above 200.',
    ],
  };
}

const TOPICS = [
  { test: /\b(school|sport|sports|play|playing|playground|kid|kids|child|children|recess)\b/i, topic: 'kids' },
  { test: /\b(run|running|jog|jogging|exercise|workout|gym|cycle|cycling|walk|walking|yoga)\b/i, topic: 'exercise' },
  { test: /\b(mask|masks|n95|kn95|respirator)\b/i, topic: 'mask' },
  { test: /\b(purifier|purifiers|filter|filters|hepa)\b/i, topic: 'purifier' },
  { test: /\b(window|windows|ventilate|ventilation|fresh air)\b/i, topic: 'windows' },
  { test: /\b(cook|cooking|stove|chulha|kitchen|fuel)\b/i, topic: 'cooking' },
  { test: /\b(sleep|sleeping|bedroom|night|bed)\b/i, topic: 'sleep' },
];

/** Short, rule-based answer used when the AI is unavailable. Never leaves the topic of air quality. */
export function fallbackAnswer(profile, analysis, question) {
  const aqi = profile.aqi;
  const w = profile.airWindow;
  const top = analysis.actions[0];
  const topic = TOPICS.find((t) => t.test.test(question))?.topic;
  const sensitive = profile.kids || profile.elderly || profile.respiratory || profile.pregnant;
  const slot = w
    ? ` If you go out, ${hh(w.bestStart)} to ${hh(w.bestEnd)}${dayWord(w)} is the cleanest window (about AQI ${w.bestAqi}).`
    : '';
  const head = `Air is ${analysis.category.name.toLowerCase()} (AQI ${aqi}).`;
  const doctor = ' For chest pain, wheezing or breathlessness, see a doctor.';
  switch (topic) {
    case 'kids':
      return aqi > 200
        ? `${head} Keep children's play and sports indoors today: at this level their lungs take in more smog per kilo than adults do.${slot}${doctor}`
        : aqi > 100
          ? `${head} Short, gentle outdoor time is fine for most children, but skip hard running games and move sports indoors if you can.${slot}`
          : `${head} Outdoor play is fine for most children today.`;
    case 'exercise':
      return aqi > 150
        ? `${head} Move hard exercise indoors today. Heavy breathing pulls fine particles deep into the lungs, so the effect of a run outside is much larger than a quiet walk.${slot}`
        : `${head} Light exercise outside is reasonable. Choose quieter streets away from traffic.${slot}`;
    case 'mask':
      return profile.mask === 'n95'
        ? `${head} Your N95 is the right choice. It only works if it seals around nose and cheeks, so check the fit and replace it when it gets damp or loose.`
        : `${head} Pick an N95 or KN95 over a cloth mask: it filters most fine particles, while cloth mostly stops large dust. It needs a snug seal to work.`;
    case 'purifier':
      return profile.purifier
        ? `${head} Keep your purifier running in the room you use most with the door closed, and replace the filter on schedule.`
        : `${head} A HEPA purifier in the room you use most cuts the fine particles you breathe indoors. A box fan with a MERV 13 filter taped on is a low-cost alternative.`;
    case 'windows':
      return aqi > 100
        ? `${head} Keep windows closed on smoggy days; the effect is large because you spend most of your day indoors.${slot}`
        : `${head} Air is fine to let in. Open windows when the air is cleanest and close them if it worsens.`;
    case 'cooking':
      return profile.cooking === 'induction'
        ? `${head} Induction makes no combustion smoke, so your kitchen is not adding particles.`
        : `${head} Cooking smoke is a big indoor source. Use the exhaust fan or crack a window beside the stove, and move toward ${profile.cooking === 'biomass' ? 'LPG, then induction' : 'induction'} when you can.`;
    case 'sleep':
      return `${head} Close the bedroom door and run a purifier or a box-fan filter overnight. It is the longest stretch you spend in one room, so it counts.`;
    default:
      return top
        ? `${head} Your biggest single change is to ${top.title.charAt(0).toLowerCase()}${top.title.slice(1)}, worth about ${Math.round(top.savingPct)}% less exposure.${sensitive ? ' Because your household includes sensitive people, prioritise it.' : ''}${slot}`
        : `${head} Your routine is already well protected. Keep windows closed on bad days and keep the purifier running.${slot}`;
  }
}
