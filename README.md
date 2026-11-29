# Clear Day: Urban Air Quality Assistant

A GenAI-powered assistant that helps families and communities get through severe winter smog. It suggests low-emission daily routines, indoor air quality hacks and sustainable alternatives tailored to a household, and explains the **direct impact** of each choice as a percentage of personal exposure.

Built for PromptWars Challenge 06. Zero setup needed to try it: without an API key it runs on built-in guidance.

## Quick start

```bash
npm install
cp .env.example .env        # optional: add XAI_API_KEY for AI-written plans
npm run dev                 # http://127.0.0.1:3000
npm run check               # lint + tests + dependency audit
```

Docker: `docker build -t clear-day . && docker run -p 3000:3000 --env-file .env clear-day`

## How it works

1. The browser sends a validated household profile (AQI, commute, home setup, who lives there).
2. A pure **exposure model** (`src/shared/exposure.js`) converts AQI to PM2.5, estimates the household's daily dose, and ranks each change by the % of exposure it removes. The same file runs in the browser for instant feedback and on the server to ground the AI.
3. The server asks Grok (xAI) for a tailored plan using those computed numbers. The reply is parsed and **re-validated against a strict schema**. If the key is missing, the call fails or the output is invalid, a deterministic fallback plan is returned, so the product always works.

```
browser ── POST /api/plan|ask ──▶ Express ──▶ zod validation ──▶ exposure model
                                                   │                   │
                                                   ▼                   ▼
                                         prompt (data-fenced) ──▶ Grok ──▶ schema check ──▶ JSON
                                                                      └─ on any failure ──▶ fallback plan
```

## Evaluation framework mapping

| Criterion | What was done |
|---|---|
| **Code quality** | ES modules, small single-purpose files, dependency injection (`createApp({ llm })`), pure shared model, ESLint with `eqeqeq`, `no-eval`, `prefer-const`; 4 runtime dependencies. |
| **Security** | See below. |
| **Efficiency** | No build step and no client framework. Live results computed locally (no network round trip). AI called only on click. Body limit 10 kB, model output capped at 1,500 tokens, one retry on 429/5xx and a hard timeout. Static assets cached in production. |
| **Testing** | 41 tests on Node's built-in runner: model maths, schema attacks, API behaviour, headers, injection, rate limits, fallback paths. `npm run coverage` for coverage. CI on Node 20 and 22. |
| **Accessibility** | Semantic landmarks, skip link, real labels, `output` elements for sliders, live regions, 44 px targets, visible focus, status never conveyed by colour alone, light and dark themes, reduced motion and forced-colors support. |
| **Problem alignment** | Location and lifestyle tailoring, daily routines, indoor hacks, sustainable swaps, community actions, and a quantified "direct impact" per choice. |

## Security design

- **Secrets**: API key only from environment, `.env` git-ignored, gitleaks in CI, never logged or sent to the browser. Errors are generic; stack traces and model errors never reach clients.
- **Input**: strict zod schemas (unknown fields rejected, numeric ranges, enums, character allow-list for free text).
- **Prompt injection**: user text is passed as JSON inside tagged data blocks, the system prompt tells the model to treat it as data, and free-text fields cannot contain `<`, `>` or quotes that would break the fence. Model output is validated against a size-bounded schema before use.
- **XSS**: strict CSP (`default-src 'none'`, `script-src 'self'`, no inline script or style, no `unsafe-*`), and the client renders everything with `textContent`.
- **Transport and headers**: Helmet, `no-referrer`, `frame-ancestors 'none'`, Permissions-Policy, HSTS and `upgrade-insecure-requests` in production, `Cache-Control: no-store` on API responses.
- **Abuse**: per-IP rate limits (10/min on AI endpoints, 120/min overall), 10 kB body cap, request timeout, no CORS.
- **Privacy**: no cookies, no database, no analytics. Nothing the user types is stored, and request bodies and coordinates are never logged.
- **Supply chain**: lockfile, `npm ci --ignore-scripts`, Dependabot, `npm audit` gate, non-root Docker image.

Report vulnerabilities as described in [SECURITY.md](SECURITY.md).

## Location-aware precautions

Press **Use my location** to fill in today's AQI and your place name automatically, or tick **Keep updating as I move** to refresh as you travel (it re-checks after about 1.5 km of movement or 30 minutes).

- The browser asks permission only when you click. If you decline, everything still works with manual entry.
- Coordinates are rounded to about 1 km in the browser and again on the server before any lookup.
- The server calls Open-Meteo (air quality, hourly forecast) and OpenStreetMap Nominatim (place name). The browser never contacts them directly, so the CSP stays `connect-src 'self'`.
- Results include today's cleanest and worst two-hour windows, which feed the ranked tips and the AI plan ("go out 14:00 to 16:00, stay in 07:00 to 09:00").
- Nothing is stored or logged. A 10-minute in-memory cache keyed by the rounded cell (max 500 entries) limits upstream calls.
- Geolocation only works over **https** or `localhost`. Behind a proxy, serve over https.
- Air data is a modelled estimate for roughly 10 km cells, so it can differ from a street-level monitor. The slider remains editable.
- Attribution: Open-Meteo (CC BY 4.0) and © OpenStreetMap contributors, shown in the app footer.

## Limits and honesty

- Numbers are **estimates** from a simplified model, meant to show relative size of choices. The cigarette equivalence is a rule of thumb.
- It uses the US AQI scale. Live AQI comes only from the location lookup, which is optional.
- It is not medical advice, and the assistant is instructed to refer symptoms to a doctor.

## Configuration

| Variable | Default | Purpose |
|---|---|---|
| `XAI_API_KEY` | none | Enables AI plans and Q&A |
| `XAI_MODEL` | `grok-4-fast-non-reasoning` | Grok model used (check console.x.ai for current names) |
| `XAI_BASE_URL` | `https://api.x.ai/v1` | API endpoint (must be https) |
| `GEOCODER_USER_AGENT` | `urban-air-assistant/1.0 (self-hosted)` | Identifies your deployment to Nominatim; add a contact email |
| `LLM_TIMEOUT_MS` | `20000` | Model call timeout |
| `HOST` / `PORT` | `127.0.0.1` / `3000` | Bind address |
| `TRUST_PROXY` | `0` | Set to `1` behind one reverse proxy |

## License

MIT
