import express from 'express';
import helmet from 'helmet';
import compression from 'compression';
import { rateLimit } from 'express-rate-limit';
import { fileURLToPath } from 'node:url';
import { profileSchema, askSchema, placeQuerySchema } from './schema.js';
import { createService } from './service.js';
import { coordsSchema } from './air.js';

const publicDir = fileURLToPath(new URL('../public/', import.meta.url));
const sharedDir = fileURLToPath(new URL('./shared/', import.meta.url));

const limiter = (limit) =>
  rateLimit({
    windowMs: 60_000,
    limit,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    message: { error: 'Too many requests. Please wait a minute and try again.' },
  });

const invalid = (res, error) =>
  res.status(400).json({ error: 'Invalid input', details: error.issues.map((i) => `${i.path.join('.') || 'body'}: ${i.message}`) });

// Aborts upstream work (the model call) as soon as the client goes away, so abandoned requests cost nothing.
function disconnectSignal(res) {
  const ctrl = new AbortController();
  res.on('close', () => {
    if (!res.writableFinished) ctrl.abort();
  });
  return ctrl.signal;
}

export function createApp({
  llm = null,
  air = null,
  places = air?.searchPlaces ?? null,
  isProd = false,
  trustProxy = 0,
  limits = {},
  log = () => {},
} = {}) {
  const app = express();
  const { createPlan, answerQuestion } = createService({ llm, log });
  app.disable('x-powered-by');
  app.set('trust proxy', trustProxy);

  app.use(
    helmet({
      contentSecurityPolicy: {
        useDefaults: false,
        directives: {
          defaultSrc: ["'none'"],
          scriptSrc: ["'self'"],
          styleSrc: ["'self'"],
          imgSrc: ["'self'", 'data:'],
          connectSrc: ["'self'"],
          fontSrc: ["'self'"],
          manifestSrc: ["'self'"],
          baseUri: ["'none'"],
          formAction: ["'self'"],
          frameAncestors: ["'none'"],
          objectSrc: ["'none'"],
          ...(isProd ? { upgradeInsecureRequests: [] } : {}),
        },
      },
      referrerPolicy: { policy: 'no-referrer' },
      crossOriginEmbedderPolicy: true,
      hsts: isProd,
    }),
  );
  app.use((_req, res, next) => {
    res.setHeader('Permissions-Policy', 'geolocation=(self), camera=(), microphone=(), payment=()');
    next();
  });
  app.use(compression());
  app.use(limiter(limits.general ?? 120));

  app.get('/healthz', (_req, res) => res.json({ status: 'ok' }));

  // Lets the page say honestly whether an AI model is connected. Reveals nothing beyond the provider's name.
  app.get('/api/status', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({ ai: Boolean(llm), provider: llm?.label ?? null });
  });

  // Location lookup: coordinates are validated, rounded, never logged and never stored.
  app.get('/api/air', limiter(limits.air ?? 30), async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!air) return res.status(503).json({ error: 'Location lookup is not enabled' });
    const parsed = coordsSchema.safeParse(req.query);
    if (!parsed.success) return invalid(res, parsed.error);
    try {
      res.json(await air(parsed.data));
    } catch (err) {
      log(`air: lookup failed (${err?.name ?? 'error'})`);
      res.status(502).json({ error: 'Air quality data is unavailable right now. Enter today\u2019s AQI yourself.' });
    }
  });

  // Place search (for people who cannot or would rather not share GPS). Only the typed name leaves the server.
  app.get('/api/places', limiter(limits.places ?? 30), async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!places) return res.status(503).json({ error: 'Place search is not enabled' });
    const parsed = placeQuerySchema.safeParse(req.query);
    if (!parsed.success) return invalid(res, parsed.error);
    try {
      res.json(await places(parsed.data));
    } catch (err) {
      log(`places: search failed (${err?.name ?? 'error'})`);
      res.status(502).json({ error: 'Place search is unavailable right now. Enter today\u2019s AQI yourself.' });
    }
  });

  const api = express.Router();
  api.use(limiter(limits.api ?? 10));
  api.use(express.json({ limit: '10kb', strict: true }));
  api.use((_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });

  api.post('/plan', async (req, res) => {
    const parsed = profileSchema.safeParse(req.body ?? {});
    if (!parsed.success) return invalid(res, parsed.error);
    res.json(await createPlan({ profile: parsed.data, signal: disconnectSignal(res) }));
  });

  api.post('/ask', async (req, res) => {
    const parsed = askSchema.safeParse(req.body ?? {});
    if (!parsed.success) return invalid(res, parsed.error);
    res.json(await answerQuestion({ ...parsed.data, signal: disconnectSignal(res) }));
  });

  api.use((_req, res) => res.status(404).json({ error: 'Not found' }));
  app.use('/api', api);

  app.use('/shared', express.static(sharedDir, { index: false, maxAge: isProd ? '1h' : 0 }));
  app.use(express.static(publicDir, { index: 'index.html', maxAge: isProd ? '1h' : 0 }));

  // Central error handler: never leak stack traces or internals.
  // eslint-disable-next-line no-unused-vars
  app.use((err, _req, res, _next) => {
    if (err?.type === 'entity.too.large') return res.status(413).json({ error: 'Request too large' });
    if (err?.type === 'entity.parse.failed') return res.status(400).json({ error: 'Invalid JSON' });
    log(`unhandled: ${err?.name ?? 'error'}`);
    res.status(500).json({ error: 'Something went wrong' });
  });

  return app;
}
