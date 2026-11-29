import { z } from 'zod';

// Letters (any script), spaces and a few punctuation marks only: no markup or control characters.
export const PLACE = /^[\p{L}\p{M}0-9 .,'\u2019-]*$/u;

const hour = z.number().int().min(0).max(24);
const aqiNum = z.number().int().min(0).max(500);

// Optional: cleanest and worst windows of today, filled in by the location lookup.
const airWindowSchema = z.strictObject({ bestStart: hour, bestEnd: hour, bestAqi: aqiNum, worstStart: hour, worstEnd: hour, worstAqi: aqiNum });

export const profileSchema = z.strictObject({
  city: z.string().trim().max(60).regex(PLACE, 'City contains unsupported characters').default(''),
  aqi: z.number().int().min(0).max(500),
  outdoorHours: z.number().min(0).max(12),
  commute: z.enum(['walk', 'two_wheeler', 'bus', 'car', 'metro']),
  peakHours: z.boolean(),
  mask: z.enum(['none', 'cloth', 'n95']),
  windows: z.enum(['open', 'closed']),
  purifier: z.boolean(),
  cooking: z.enum(['biomass', 'lpg', 'induction']),
  kids: z.boolean().default(false),
  elderly: z.boolean().default(false),
  respiratory: z.boolean().default(false),
  pregnant: z.boolean().default(false),
  airWindow: airWindowSchema.optional(),
});

export const askSchema = z.strictObject({
  profile: profileSchema,
  // eslint-disable-next-line no-control-regex
  question: z.string().trim().min(3).max(300).regex(/^[^\u0000-\u0008\u000B\u000C\u000E-\u001F<>]*$/, 'Question contains unsupported characters'),
});

const short = (n) => z.string().trim().min(1).max(n);

// Validates whatever the model returns: bounded sizes, plain strings only.
export const narrativeSchema = z.strictObject({
  summary: short(400),
  daily: z.array(z.strictObject({ when: short(40), action: short(240), impact: short(240) })).min(3).max(7),
  indoor: z.array(short(280)).min(2).max(6),
  swaps: z.array(short(280)).min(2).max(5),
  community: z.array(short(280)).min(1).max(4),
});
