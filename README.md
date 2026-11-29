# Clear Day: Urban Air Quality Assistant

A GenAI assistant that helps families and communities get through severe winter smog. It suggests **low-emission daily routines**, **indoor air quality hacks** and **sustainable alternatives** tailored to a household's location and lifestyle, and explains the **direct impact** of every choice as a percentage of personal exposure.

Built for PromptWars, **Challenge 6: Urban Air Quality Assistant**. It works with no API key at all (built-in guidance), and writes tailored plans in English, Hindi, Bengali, Telugu, Marathi, Tamil, Gujarati or Urdu when a key is added.

## 1. Chosen vertical

**Challenge 6, Urban Air Quality Assistant.** The persona is a family in a smog-hit city (the examples lean on Indian cities, but nothing is hard-coded to one) who need to decide, today, what to change about how they travel, cook, ventilate and plan their day. The assistant has to be practical (low cost, realistic), personal (location, children, older adults, health conditions) and honest about how much each choice actually helps.

## 2. Approach and logic

The key design decision: **the numbers come from code, the words come from the model.**

1. A transparent, deterministic **exposure model** (`src/shared/exposure.js`) converts AQI to PM2.5 (US EPA breakpoints), estimates the household's 24-hour dose from outdoor time, commute, mask, windows, purifier and cooking fuel, and re-computes the dose with each possible change applied. The difference is that change's **direct impact**, shown as "−32%". The same file runs in the browser (instant feedback while you move a slider) and on the server (to ground the AI).
2. The LLM is given those computed numbers and asked to write a plan around them. It is never asked to invent statistics.
3. Everything the model returns is **untrusted**: it is parsed and validated against a strict schema, and if the key is missing, the call fails or the output is invalid, a deterministic fallback plan is returned. The product always works.
4. Location tailoring: the user can share their location or just type a city. The server fetches today's hourly air quality (Open-Meteo), and the plan schedules outdoor time in the **cleanest window still ahead** and tells people to stay in during the **worst window**.

Decisions are made on context, not on generic advice: no suggestion is shown if it would save under 0.5%, mask advice depends on the mask already worn, cooking advice on the fuel, "move outdoors to midday" only if the person goes out at peak hours, and vulnerable households (children, over 65, lung or heart conditions, pregnancy) get stronger wording once the air is unhealthy.

## 3. How the solution works

```
browser ── POST /api/plan|ask ──▶ Express ──▶ zod validation ──▶ exposure model
                                                   │                   │
                                                   ▼                   ▼
                                         prompt (data-fenced) ──▶ LLM ──▶ schema check ──▶ JSON
                                                                     └─ on any failure ──▶ fallback plan
browser ── GET /api/air|places ──▶ Express ──▶ Open-Meteo / Nominatim (coordinates rounded to ~1 km)
```

```
src/
  app.js          Express app factory (headers, rate limits, routes); dependency-injected
  server.js       Process wiring, timeouts, graceful shutdown
  config.js       Validated environment, provider detection (Gemini, Groq, xAI)
  llm.js          OpenAI-compatible client: timeout, one retry, abort support, model listing
  service.js      Plan and Q&A orchestration with validation and fallback
  air.js          Open-Meteo air quality + place search, Nominatim place names, bounded cache
  prompt.js       Prompt construction (user data fenced as untrusted, language rule)
  schema.js       zod schemas for requests and model output
  fallback.js     Deterministic plan and answers (English)
  diagnose.js     Self-test behind `npm run check:ai`
  shared/         exposure.js, forecast.js, languages.js: pure, run in browser and server
public/           No-build front end: ES modules, textContent only
  page.js         Page logic (nothing runs on import)     render.js  Pure rendering
  api.js          Calls to this app's API                 location.js  Geolocation + place search
scripts/          check-ai.js (key and model self-test)
test/, testkit/   170 tests on node:test; jsdom + axe-core helpers
```

Using the app: set your household answers (or press **Use my location** / type a city and **Find**), read the ranked changes, press **Write my plan** for a day-by-day routine, indoor hacks, greener swaps and community actions, or **Ask a question** (for example "Can the kids go to school sports today?"). **Print or save as PDF** produces a clean printable plan.

## 4. Run it

Requires Node 20.18 or newer (22 recommended).

```bash
npm install
cp .env.example .env     # then add ONE API key (see below); optional, the app works without it
npm run check:ai         # confirms your key and model work (skip if you set no key)
npm run dev              # http://127.0.0.1:3000
```

| Command                | What it does                                                             |
| ---------------------- | ------------------------------------------------------------------------ |
| `npm start`            | Run the server                                                           |
| `npm run check:ai`     | Self-test: sends a real plan request, validates it, explains any failure |
| `npm test`             | All 170 tests                                                            |
| `npm run coverage`     | Tests plus a 90% line-coverage gate (currently about 99%)                |
| `npm run lint`         | ESLint                                                                   |
| `npm run format:check` | Prettier (`npm run format` fixes)                                        |
| `npm run check`        | lint + format + tests + dependency audit                                 |

Docker: `docker build -t clear-day . && docker run -p 3000:3000 --env-file .env clear-day`

### API keys

One key is enough. Put it in `.env` (never commit it).

| Provider                                   | Variable         | Get a key                          | Default model                 |
| ------------------------------------------ | ---------------- | ---------------------------------- | ----------------------------- |
| **Google Gemini** (recommended, free tier) | `GEMINI_API_KEY` | https://aistudio.google.com/apikey | `gemini-3.8-flash`            |
| Groq (free tier)                           | `GROQ_API_KEY`   | https://console.groq.com/keys      | `openai/gpt-oss-120b`         |
| xAI Grok (paid)                            | `XAI_API_KEY`    | https://console.x.ai               | `grok-4-1-fast-non-reasoning` |

No other keys are needed: air quality (Open-Meteo) and place names (OpenStreetMap Nominatim) are free and keyless. Model names change; if `npm run check:ai` reports a model as not found, it lists the models your key can use, and you set `LLM_MODEL=` in `.env`.

## 5. Assumptions

- **Estimates, not measurements.** The exposure model is deliberately simple. Every multiplier in `exposure.js` (commute, mask fit, window leakage, cooking smoke, purifier share) is a documented rule of thumb that shows the _relative_ size of choices, not anyone's true dose.
- The cigarette equivalence is the rule of thumb that 22 µg/m³ of PM2.5 over a day is about one cigarette (Berkeley Earth).
- The **US AQI scale** is used. Live AQI comes only from the optional location lookup; otherwise the user sets it (the slider says where to read it).
- Smog is assumed to be thickest at dawn and in the evening (typical of winter inversions) and cleaner at midday.
- Air data is a **modelled estimate for roughly 10 km cells**, so it can differ from a street-level monitor. The slider stays editable.
- "Today" for the cleanest and worst windows uses the location's own timezone, and only hours still ahead; late in the day it switches to tomorrow and says so.
- Built-in fallback guidance is English only. Other languages need an AI key, and the interface says so.
- This is general guidance, not medical advice. The assistant is instructed to refer symptoms such as chest pain or breathlessness to a doctor.
- No data is stored: no accounts, cookies, database or analytics.

## 6. How it maps to the evaluation focus areas

| Area                  | What was done                                                                                                                                                                                                                                                                                                                                                                                        |
| --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Problem alignment** | Location and lifestyle tailoring, daily routines timed to the cleanest and worst hours ahead, indoor hacks, sustainable swaps, community actions, and a quantified direct impact per choice. Plans in 8 languages.                                                                                                                                                                                   |
| **Code quality**      | ES modules and small single-purpose files, dependency injection (`createApp({ llm, air })`, `createService`), a pure shared model, no side effects on import in the front end, JSDoc on public functions, ESLint, Prettier and `.editorconfig`, 5 runtime dependencies, CI on Node 20 and 22, CodeQL.                                                                                                |
| **Security**          | See section 7.                                                                                                                                                                                                                                                                                                                                                                                       |
| **Efficiency**        | No build step or client framework. Live results are computed locally and coalesced to one render per frame. The model is called only on click and **cancelled if the client disconnects**. gzip, `modulepreload`, cache headers, identical concurrent air lookups share one upstream call, bounded in-memory caches, 10 kB body limit, capped model output, one retry on 429/5xx and a hard timeout. |
| **Testing**           | 170 tests (about 99% line coverage, gated at 90% in CI): exposure maths including a 400-case fuzz, schema attacks, API behaviour, headers, injection, rate limits, fallback paths, provider detection, location flows, the real front end in jsdom (rendering, XSS-safety, language tagging, error states), and the key self-test. The served browser module graph is verified end to end.           |
| **Accessibility**     | See section 8.                                                                                                                                                                                                                                                                                                                                                                                       |

## 7. Security design

- **Secrets**: API key only from the environment. `.env` is git-ignored and excluded from the Docker image, gitleaks runs in CI, and the key is never logged or sent to the browser. Errors are generic: stack traces, provider responses and keys never reach clients or logs. `/api/status` reveals only whether AI is on and the provider's name.
- **Input**: strict zod schemas (unknown fields rejected, numeric ranges, enums, a character allow-list for free text, repeated query parameters rejected).
- **Prompt injection**: user text is passed as JSON inside tagged data blocks, the system prompt treats it as data, and free text cannot contain `<`, `>` or quotes that would break the fence. **Model output is untrusted too**: it is validated against a size-bounded schema that rejects markup and control characters, and free-form answers are stripped and length-capped. The language setting is an enum, so it cannot carry instructions.
- **XSS**: strict CSP (`default-src 'none'`, `script-src 'self'`, no inline script or style, no `unsafe-*`), and the client renders everything with `textContent`. Tests include hostile model output.
- **Transport and headers**: Helmet, `no-referrer`, `frame-ancestors 'none'`, COOP/CORP/COEP, Permissions-Policy, HSTS and `upgrade-insecure-requests` in production, `Cache-Control: no-store` on API responses.
- **Abuse**: per-IP rate limits (10/min on AI endpoints, 30/min on location and place search, 120/min overall), 10 kB body cap, request, header and keep-alive timeouts, no CORS.
- **Privacy**: no cookies, no database, no analytics. Coordinates are rounded to about 1 km in the browser and again on the server, and are never logged. Place search sends only the typed name.
- **Supply chain**: lockfile, `npm ci --ignore-scripts`, Dependabot, an `npm audit` gate, CodeQL, a non-root Docker image.

Report vulnerabilities as described in [SECURITY.md](SECURITY.md).

## 8. Accessibility

- Semantic landmarks, a skip link, real labels, `output` elements and `aria-valuetext` on sliders (value and category in words), polite live regions, focus moved to the plan when it is ready, 44 px minimum targets, visible focus, status never conveyed by colour alone, no horizontal scroll down to 320 px.
- Light and dark themes, reduced motion, forced-colors and print support.
- **Contrast is tested**, including worst case: all text meets 4.5:1 and chart bars meet 3:1 in both themes, and a test checks text on the page background under the strongest smog haze (AQI 500).
- **Languages**: generated text is tagged with its own `lang` (and `dir="rtl"` for Urdu) while headings stay in the page language, so screen readers switch voices correctly.
- Screen-reader-only text carries the meaning of the percentage badges and bars (no `aria-label` on plain text elements).
- **Automated audits**: axe-core runs in the test suite on the real page before and after a plan is written. The same audit with real layout and colour contrast was run in Chromium in light and dark themes at AQI 500: 0 violations.

## 9. Location-aware precautions

Two ways to get today's air quality, so nobody is stuck: **Use my location** (optionally **Keep updating as I move**, which re-checks after about 1.5 km or 30 minutes), or type a city and press **Find** (no permission needed; useful when location services are off or the site is served over plain http, where browsers block geolocation). Declined or failed lookups say why and point to the other route. Nothing is stored or logged; caches are in memory and bounded. Attribution: Open-Meteo (CC BY 4.0) and © OpenStreetMap contributors, shown in the app footer.

## 10. Configuration

| Variable                                          | Default                                 | Purpose                                                      |
| ------------------------------------------------- | --------------------------------------- | ------------------------------------------------------------ |
| `GEMINI_API_KEY` / `GROQ_API_KEY` / `XAI_API_KEY` | none                                    | Enables AI plans and Q&A (one is enough)                     |
| `LLM_API_KEY`                                     | none                                    | Generic key; provider detected from its prefix               |
| `LLM_PROVIDER`                                    | detected                                | `gemini`, `groq` or `xai`, to override detection             |
| `LLM_MODEL`                                       | provider default                        | Model name                                                   |
| `LLM_BASE_URL`                                    | provider default                        | API endpoint (https only)                                    |
| `LLM_TIMEOUT_MS`                                  | `20000`                                 | Model call timeout                                           |
| `GEOCODER_USER_AGENT`                             | `urban-air-assistant/1.1 (self-hosted)` | Identifies your deployment to Nominatim; add a contact email |
| `HOST` / `PORT`                                   | `127.0.0.1` / `3000`                    | Bind address                                                 |
| `TRUST_PROXY`                                     | `0`                                     | Set to `1` behind one reverse proxy                          |

## License

MIT
