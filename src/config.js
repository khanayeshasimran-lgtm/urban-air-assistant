import { z } from 'zod';

const schema = z.object({
  NODE_ENV: z.string().default('development'),
  PORT: z.coerce.number().int().min(0).max(65535).default(3000),
  HOST: z.string().default('127.0.0.1'),
  ANTHROPIC_API_KEY: z.string().trim().optional(),
  ANTHROPIC_MODEL: z.string().default('claude-sonnet-5-5'),
  LLM_TIMEOUT_MS: z.coerce.number().int().min(1000).max(60000).default(20000),
  TRUST_PROXY: z.coerce.number().int().min(0).max(5).default(0),
});

export function loadConfig(env = process.env) {
  const parsed = schema.safeParse(env);
  if (!parsed.success) {
    const fields = parsed.error.issues.map((i) => i.path.join('.')).join(', ');
    throw new Error(`Invalid configuration: ${fields}`);
  }
  const c = parsed.data;
  return {
    isProd: c.NODE_ENV === 'production',
    port: c.PORT,
    host: c.HOST,
    apiKey: c.ANTHROPIC_API_KEY || undefined,
    model: c.ANTHROPIC_MODEL,
    llmTimeoutMs: c.LLM_TIMEOUT_MS,
    trustProxy: c.TRUST_PROXY,
  };
}
