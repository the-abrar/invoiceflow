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

- **Pre-existing integration test failures** (`stripe-webhook.test.ts`) — FIXED at Day 13 start.
  - Symptom: 8 of 17 stripe-webhook integration tests failed (case 2 `resWrong.json is not a function`; cases 1/3/4/13/14/15 "expected 'FREE' to be 'PRO'").
  - Root cause (all in test setup, not in the security checks):
    * case 2: `post()` already awaits `.json()`, but the test called `await resWrong.json()`.
    * cases 1/3/4/13/14/15: org seeded with an explicit `stripeCustomerId` but `checkoutEvent` used a different default customer, tripping the intentional `customer_mismatch` guard → org stayed FREE.
    * case 5: `subscriptionEvent` minted a new `sub id` per call, tripping the intentional `wrong_subscription` guard.
    * case 14: the caught `updateMany` P2002 aborted the Postgres transaction, dooming the subsequent `stripeEvent.update` (P2039); added a pre-check so the exception never occurs.
    * case 15: `next/cache` was not mocked (every sibling integration test mocks it), so `revalidatePath` threw instead of `redirect`'s `REDIRECT_TO`.
  - Fix: test-setup corrections + one small `stripe-webhook.ts` pre-check; the `customer_mismatch`/`wrong_subscription` security checks were kept intact.
  - Severity: resolved. All 17 stripe-webhook + all public-invoice integration tests pass.

- **test:layout** requires Playwright browsers and a dev server; not run in CI.
  - Symptom: `npm run test:layout` starts `npm run dev` and checks each dashboard page at 375/768/950/1280/1564/1920 px for horizontal overflow.
  - The Day 13 Overview page passes at all viewports (chart never overflows its card).
  - Pre-existing: the `invoices` and `clients` tables overflow horizontally at 375px (a `TABLE.w-full` too wide for mobile). Not introduced by Day 13; out of scope for Day 13 (no Day 14+ UI polish).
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

- **handleInvoicePaymentCompleted: no amount/currency cross-check.**
  - Symptom: a `checkout.session.completed` (mode: payment) marks the invoice PAID without verifying that Stripe's `amount_total`/`currency` match the invoice total/currency.
  - Suspected cause: the handler trusts the session metadata/org and delegates to `markInvoicePaid`; it does not compare `session.amount_total` with `calcTotals(items, vatBps).total` or `session.currency` with `invoice.currency`.
  - Severity: medium. Cross-org and idempotency guards are in place; amount mismatch is theoretical in test mode but should be reconciled. Tracked to be fixed after Day 15.

## Day 13

- **Dashboard metric scale limit.**
  - Symptom: `loadDashboardRows` fetches all `SENT` invoices plus `PAID` invoices in the 12-month window, capped at `DASHBOARD_MAX_ROWS = 5000` per query; beyond that `truncated: true` and an amber "Showing partial data" note renders.
  - Suspected cause: per-invoice VAT rounding (`calcTotals`) cannot be pushed into SQL `groupBy`, so aggregation is done in TS over bounded rows.
  - Severity: low. Documented in README ("Dashboard & metrics"). At larger scale this moves to SQL aggregation or a materialized summary table.
