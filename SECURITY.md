# Security policy

## Reporting a vulnerability

Please do not open a public issue. Use GitHub's private vulnerability reporting ("Security" tab, "Report a vulnerability") or email the maintainers. Include steps to reproduce and the affected version. We aim to acknowledge reports within 3 working days.

## Scope and design

See "Security design" in the README. Notable guarantees: no secrets in the client, no stored user data, strict CSP, validated inputs and validated model output.

## Operating guidance

- Never commit `.env`. Rotate `ANTHROPIC_API_KEY` immediately if exposed.
- Run behind HTTPS and set `NODE_ENV=production` and `TRUST_PROXY=1` when behind a single proxy.
- Run `npm run audit` regularly and keep Dependabot updates merged.
