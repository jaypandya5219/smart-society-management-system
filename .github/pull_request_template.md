## Summary
<!-- Describe what this pull request changes and why -->

## Type of change
- [ ] Feature
- [ ] Bug fix
- [ ] Security / Production hardening
- [ ] Documentation / Config

## Pre-merge checklist
- [ ] `npm test` passes cleanly (`server/test/production.test.js`)
- [ ] `npm run build` completes with zero errors
- [ ] `npm audit`, `npm audit --prefix server`, and `npm audit --prefix client` report 0 vulnerabilities
- [ ] Any new or changed `/api/*` endpoint has a strict schema in `server/src/security/validation.js`
- [ ] All SQL queries work on both **PostgreSQL** and **SQLite** (no SQLite-only functions like `datetime()`, `strftime()`, `julianday()`)
- [ ] No `.env` files, secrets, tokens, or `server/data/` / `server/uploads/` artifacts committed
