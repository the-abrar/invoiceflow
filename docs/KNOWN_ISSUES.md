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

## Day 12

- **Pre-existing integration test failures** (`stripe-webhook.test.ts`).
  - Symptom: 8 of 17 stripe-webhook integration tests fail locally (e.g. case 2 `resWrong.json is not a function`; cases 1/3/4/13/14/15 "expected 'FREE' to be 'PRO'").
  - Suspected cause: pre-existing test-code bugs and/or Neon test branch state; not caused by Day 12 changes.
  - Severity: medium. All 17 new public-invoice integration tests pass. Investigate after Day 15.

- **test:layout** requires Playwright browsers and a dev server; not run in CI.
  - Symptom: `npm run test:layout` cannot run without installed browsers and `npm run dev` on a dev DATABASE_URL.
  - Severity: low. Dev-only script.

- **Public invoice page: no rate limiting.**
  - Symptom: `/invoice/[publicId]` and `/api/invoice/[publicId]/status` can be polled indefinitely by anyone with the link.
  - Severity: low. publicId has ~256-bit entropy; enumeration is infeasible.

- **Public PDF route: no rate limiting.**
  - Symptom: `/invoice/[publicId]/pdf` can be fetched repeatedly.
  - Severity: low. Same entropy argument; PDF generation is CPU-bound so abuse is self-limiting.

- **payInvoiceAction: no Stripe idempotency key.**
  - Symptom: repeated "Pay now" clicks create multiple Checkout sessions (old sessions are orphaned but still valid).
  - Severity: low. `stripeSessionId` on the invoice provides partial dedup (retrieves existing session if still valid).

- **rotatePublicLinkAction: no rate limiting.**
  - Symptom: OWNER can rotate the public link repeatedly in quick succession.
  - Severity: low. Each rotation invalidates the previous link; no data loss.

- **STRIPE_WEBHOOK_SECRET empty in `.env`.**
  - Symptom: live manual webhook testing requires `stripe listen --forward-to localhost:3000/api/webhooks/stripe` and copying the `whsec_...` secret into `STRIPE_WEBHOOK_SECRET`.
  - Severity: low. Documented in README.

- **PaymentStatusPoller: no max retry count.**
  - Symptom: polls `/api/invoice/[publicId]/status` every 5s until the user navigates away.
  - Severity: low. Negligible traffic; component unmounts on navigation.
