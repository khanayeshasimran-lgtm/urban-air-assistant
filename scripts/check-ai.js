// Usage: npm run check:ai   (reads .env). Exits 0 when the AI path works, 1 otherwise.
import { loadConfig } from '../src/config.js';
import { createLlm } from '../src/llm.js';
import { diagnose } from '../src/diagnose.js';

const config = loadConfig();
const llm = createLlm({
  apiKey: config.apiKey,
  model: config.model,
  timeoutMs: config.llmTimeoutMs,
  baseUrl: config.baseUrl,
  label: config.providerLabel,
  temperature: config.temperature,
  extraBody: config.extraBody,
});
const { ok, lines } = await diagnose({ llm });
console.log(lines.join('\n'));
process.exit(ok ? 0 : 1);
