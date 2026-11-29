# Security policy

## Reporting a vulnerability

Please do not open a public issue. Use GitHub's private vulnerability reporting ("Security" tab, "Report a vulnerability"). Include steps to reproduce and the affected version. We aim to acknowledge reports within 3 working days.

## Scope and design

See "Security design" in the README. Notable guarantees: no secrets in the client, no stored user data, strict CSP, validated inputs and validated model output.

## Handling API keys

- Keys live only in `.env` (git-ignored and excluded from the Docker image) or in your host's secret store. Never paste a key into an issue, a chat, a screenshot or a zip you share.
- If a key has ever left your machine, treat it as exposed: revoke it in the provider console (aistudio.google.com, console.groq.com or console.x.ai) and create a new one.
- CI runs gitleaks on every push to catch accidental commits.

## Operating guidance

- Run behind HTTPS and set `NODE_ENV=production` and `TRUST_PROXY=1` when behind a single proxy.
- Run `npm run audit` regularly and keep Dependabot updates merged.
