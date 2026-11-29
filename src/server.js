import { loadConfig } from './config.js';
import { createLlm } from './llm.js';
import { createApp } from './app.js';
import { createAirService } from './air.js';

const config = loadConfig();
const log = (msg) => console.error(`[${new Date().toISOString()}] ${msg}`); // never log request bodies or PII
const llm = createLlm({ apiKey: config.apiKey, model: config.model, timeoutMs: config.llmTimeoutMs, baseUrl: config.baseUrl });

if (!llm) log('XAI_API_KEY not set: running with built-in guidance only.');

const air = createAirService({ userAgent: config.geocoderUserAgent });
const app = createApp({ llm, air, isProd: config.isProd, trustProxy: config.trustProxy, log });
const server = app.listen(config.port, config.host, () => {
  log(`Listening on http://${config.host}:${config.port} (${llm ? 'AI enabled' : 'AI disabled'})`);
});

function shutdown(signal) {
  log(`${signal} received, shutting down`);
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(1), 10_000).unref();
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
