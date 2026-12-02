# Known issues

Short log of bugs, risks, shortcuts and untested UI flows noticed during
development. Entries: area, symptom, suspected cause, severity. Small obvious
bugs are fixed immediately; the rest are tracked here to be fixed after Day 15.
Automated gates (lint, typecheck, unit tests, build, test:layout) must stay
green regardless.

## Pre-existing (noted at Day 11 start)

- **Build** – `pg-native` module warning at build time (`node_modules/pg/lib/native/client.js`).
  - Symptom: build prints "Module not found: Can't resolve 'pg-native'".
  - Suspected cause: the `pg` package ships an optional native client entrypoint that Next.js tries to resolve.
  - Severity: low. Build succeeds; the app uses `@prisma/adapter-pg`, not `pg-native`.

- **Integration tests** – `npm run test:integration` requires `TEST_DATABASE_URL`/`TEST_DIRECT_URL` pointing at an isolated Neon `test` branch.
  - Symptom: the integration suite aborts if those env vars are missing or equal to the main DB URLs (see `src/tests/integration/setup.ts`).
  - Suspected cause: safety guard to never run integration tests against the main database.
  - Severity: medium. Cannot run locally without a Neon test branch; runs in CI.

## Day 11

- **Local vs production webhook secrets are different.**
  - Symptom: `stripe listen` prints a `whsec_...` secret that works only for `localhost` (via `stripe listen --forward-to`). The Stripe Dashboard endpoint secret (for the live Vercel URL) is a different secret and must be set as `STRIPE_WEBHOOK_SECRET` in Vercel.
  - Suspected cause: Stripe signs per-endpoint; the CLI endpoint and the dashboard endpoint are distinct endpoints.
  - Severity: low. Documented in README ("Local setup (Stripe CLI)" and "Production webhook (Vercel)").

- **Integration tests** (`npm run test:integration`) require a Neon `test` branch (`TEST_DATABASE_URL`/`TEST_DIRECT_URL`); they abort locally without it (guard in `src/tests/integration/setup.ts`).
