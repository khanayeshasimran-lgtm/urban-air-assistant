import { z } from 'zod';
import { LANGUAGE_CODES } from './shared/languages.js';

// Letters (any script), spaces and a few punctuation marks only: no markup or control characters.
export const PLACE = /^[\p{L}\p{M}0-9 .,'\u2019-]*$/u;

const hour = z.number().int().min(0).max(24);
const aqiNum = z.number().int().min(0).max(500);

// Optional: cleanest and worst windows of today, filled in by the location lookup.
const airWindowSchema = z.strictObject({
  bestStart: hour,
  bestEnd: hour,
  bestAqi: aqiNum,
  worstStart: hour,
  worstEnd: hour,
  worstAqi: aqiNum,
  day: z.enum(['today', 'tomorrow']).optional(), // 'tomorrow' when too little of today is left
});

// Coordinates for a place search result: rounded client-side, validated again on the server.
export const placeQuerySchema = z.strictObject({
  q: z.string().trim().min(2).max(60).regex(PLACE, 'Place name contains unsupported characters'),
});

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
  language: z.enum(LANGUAGE_CODES).default('en'), // language the AI writes in
  airWindow: airWindowSchema.optional(),
});

// A question is plain text: no markup and no control characters (tab, newline and carriage return are fine).
// eslint-disable-next-line no-control-regex
const SAFE_QUESTION = /^[^\u0000-\u0008\u000B\u000C\u000E-\u001F<>]*$/;

export const askSchema = z.strictObject({
  profile: profileSchema,
  question: z.string().trim().min(3).max(300).regex(SAFE_QUESTION, 'Question contains unsupported characters'),
});

// Model output is untrusted: bounded length, and no markup or control characters at all.
// eslint-disable-next-line no-control-regex
const SAFE_TEXT = /^[^<>\u0000-\u0008\u000B\u000C\u000E-\u001F]*$/;
const short = (n) => z.string().trim().min(1).max(n).regex(SAFE_TEXT, 'unsupported characters');

// Validates whatever the model returns: bounded sizes, plain strings only.
export const narrativeSchema = z.strictObject({
  summary: short(400),
  daily: z
    .array(z.strictObject({ when: short(40), action: short(240), impact: short(240) }))
    .min(3)
    .max(7),
  indoor: z.array(short(280)).min(2).max(6),
  swaps: z.array(short(280)).min(2).max(5),
  community: z.array(short(280)).min(1).max(4),
});
