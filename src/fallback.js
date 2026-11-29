// Deterministic guidance used when no API key is set, or the model fails or returns invalid output.
// Keeps the product useful offline and makes the AI path non-critical.

const hh = (h) => `${String(h % 24).padStart(2, '0')}:00`;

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
      { when: 'Morning', action: w ? `Keep windows shut and stay in around ${hh(w.worstStart)} to ${hh(w.worstEnd)}, when air near you is forecast to be worst (about AQI ${w.worstAqi}).` : 'Keep windows shut and check the hourly AQI before leaving.', impact: 'Smog is usually thickest at dawn, so staying sealed in avoids the worst of it.' },
      { when: 'Commute', action: profile.mask === 'n95' ? 'Keep your N95 snug on every trip.' : 'Wear a snug N95 or KN95 outside.', impact: 'A sealed N95 blocks most fine dust that cloth masks let through.' },
      { when: 'Midday', action: w ? `Do errands, walks and children\u2019s outdoor time between ${hh(w.bestStart)} and ${hh(w.bestEnd)}, the cleanest window today (about AQI ${w.bestAqi}).` : 'Do errands, walks and children\u2019s outdoor time now, if you must go out.', impact: 'Midday air is often cleaner once the sun lifts the cold layer.' },
      { when: 'Evening', action: 'Cook with the exhaust on or a window cracked beside the stove.', impact: 'Removes cooking smoke where it starts, before it fills the home.' },
      { when: 'Night', action: 'Run the purifier or a DIY box-fan filter in the bedroom with the door closed.', impact: 'Cleaner air for the longest stretch you spend in one room.' },
    ],
    indoor: [
      'Wet-mop floors and wipe surfaces instead of dry sweeping, which lifts settled dust back into the air.',
      'Seal door and window gaps with draught strips to cut how much smog leaks in.',
      'Avoid incense, candles and mosquito coils on bad days; they add fine particles indoors.',
      vulnerable ? 'Pick one room as the cleanest-air room for children, older adults or anyone with breathing trouble, and keep it closed.' : 'Keep one room closed and filtered as a refuge on the worst days.',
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
