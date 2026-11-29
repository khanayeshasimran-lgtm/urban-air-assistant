import { z } from 'zod';

// Three OpenAI-compatible providers are supported. One API key is enough: the provider follows from
// which variable holds the key (GEMINI_API_KEY, GROQ_API_KEY), or from the key's prefix when the
// generic LLM_API_KEY / XAI_API_KEY is used. LLM_PROVIDER overrides detection.
//
// Model names change often. If a default is retired, `npm run check:ai` says so and lists the models
// your key can use; set LLM_MODEL to one of them. For the fastest replies on Gemini try gemini-3.5-flash-lite.
export const PROVIDERS = Object.freeze({
  gemini: {
    label: 'Gemini',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
    model: 'gemini-3.8-flash',
    temperature: undefined, // Google recommends leaving Gemini 3 models at their default
  },
  groq: {
    label: 'Groq',
    baseUrl: 'https://api.groq.com/openai/v1',
    model: 'openai/gpt-oss-120b', // llama-3.3-70b-versatile was retired on Groq on 2026-08-16
    temperature: 0.4,
  },
  xai: {
    label: 'Grok',
    baseUrl: 'https://api.x.ai/v1',
    model: 'grok-4-1-fast-non-reasoning',
    temperature: 0.4,
  },
});

const optionalText = z.string().trim().optional();
const httpsUrl = z
  .string()
  .trim()
  .url()
  .refine((u) => u.startsWith('https://'), 'must use https')
  .optional();

const schema = z.object({
  NODE_ENV: z.string().default('development'),
  PORT: z.coerce.number().int().min(0).max(65535).default(3000),
  HOST: z.string().default('127.0.0.1'),
  LLM_PROVIDER: z.enum(['gemini', 'groq', 'xai']).optional(),
  LLM_API_KEY: optionalText,
  GEMINI_API_KEY: optionalText,
  GROQ_API_KEY: optionalText,
  XAI_API_KEY: optionalText,
  LLM_MODEL: optionalText,
  LLM_BASE_URL: httpsUrl,
  XAI_MODEL: optionalText, // legacy name, only honoured for the xAI provider
  XAI_BASE_URL: httpsUrl, // legacy name, only honoured for the xAI provider
  GEOCODER_USER_AGENT: z.string().trim().min(5).max(200).default('urban-air-assistant/1.0 (self-hosted)'),
  LLM_TIMEOUT_MS: z.coerce.number().int().min(1000).max(60000).default(30000),
  TRUST_PROXY: z.coerce.number().int().min(0).max(5).default(0),
});

/** Picks the provider from the key's origin (which variable) or, failing that, its prefix. */
export function pickProvider(key, explicit, source = 'LLM_API_KEY') {
  if (explicit) return explicit;
  if (source === 'GEMINI_API_KEY') return 'gemini';
  if (source === 'GROQ_API_KEY') return 'groq';
  if (key?.startsWith('gsk_')) return 'groq';
  if (key?.startsWith('AIza') || key?.startsWith('AQ.')) return 'gemini';
  return 'xai';
}

/**
 * Reasoning models think before they answer, which costs time and output tokens. Ask for light thinking so
 * plans arrive in seconds and the JSON is not cut off. Only sent to models documented to accept it.
 */
function extraBodyFor(provider, model) {
  const thinks = (provider === 'groq' && /gpt-oss/i.test(model)) || (provider === 'gemini' && /^gemini-3/i.test(model));
  return thinks ? { reasoning_effort: 'low' } : {};
}

export function loadConfig(env = process.env) {
  const parsed = schema.safeParse(env);
  if (!parsed.success) {
    const fields = parsed.error.issues.map((i) => i.path.join('.')).join(', ');
    throw new Error(`Invalid configuration: ${fields}`);
  }
  const c = parsed.data;
  const source = ['LLM_API_KEY', 'GEMINI_API_KEY', 'GROQ_API_KEY', 'XAI_API_KEY'].find((name) => c[name]);
  const apiKey = source ? c[source] : undefined;
  const provider = pickProvider(apiKey, c.LLM_PROVIDER, source);
  const defaults = PROVIDERS[provider];
  const isXai = provider === 'xai';
  const model = c.LLM_MODEL || (isXai && c.XAI_MODEL) || defaults.model;
  return {
    isProd: c.NODE_ENV === 'production',
    port: c.PORT,
    host: c.HOST,
    apiKey,
    provider,
    providerLabel: defaults.label,
    model,
    baseUrl: c.LLM_BASE_URL || (isXai && c.XAI_BASE_URL) || defaults.baseUrl,
    temperature: defaults.temperature,
    extraBody: extraBodyFor(provider, model),
    geocoderUserAgent: c.GEOCODER_USER_AGENT,
    llmTimeoutMs: c.LLM_TIMEOUT_MS,
    trustProxy: c.TRUST_PROXY,
  };
}
