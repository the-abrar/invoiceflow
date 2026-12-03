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
  - FIXED at Day 14: the `invoices` and `clients` tables now wrap in `min-w-0 overflow-x-auto`, and the public invoice table is likewise wrapped. All dashboard pages + the public invoice page pass at all 6 viewports; an axe accessibility check (no serious/critical violations) is included.
  - Severity: resolved.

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

- **handleInvoicePaymentCompleted: no amount/currency cross-check.** FIXED at Day 14.
  - Symptom: a `checkout.session.completed` (mode: payment) marked the invoice PAID without verifying that Stripe's `amount_total`/`currency` match the invoice total/currency.
  - Root cause: the handler trusted the session metadata/org and delegated to `markInvoicePaid`; it did not compare `session.amount_total` with `calcTotals(items, vatBps).total` or `session.currency` with `invoice.currency`.
  - Fix: `handleInvoicePaymentCompleted` now loads the invoice + items through `tenantDb(orgId, tx)` (cross-org id => `invoice_not_found`), ignores DRAFT invoices (`invoice_not_sent`), ignores already-PAID invoices (`already_paid`, no second PAID event), and verifies `session.currency` (lowercased) equals the invoice currency and `session.amount_total` equals `calcTotals(items, vatBps).total` before calling `markInvoicePaid`. A mismatch is ignored with reason `amount_mismatch`, the invoice stays SENT, returns 200, and logs only the event id and invoice id.
  - Severity: resolved. Integration cases added (amount mismatch, currency mismatch, rounding-sensitive exact match, cross-org, draft, already paid, 5 parallel identical events).

## Day 13

- **Dashboard metric scale limit.**
  - Symptom: `loadDashboardRows` fetches all `SENT` invoices plus `PAID` invoices in the 12-month window, capped at `DASHBOARD_MAX_ROWS = 5000` per query; beyond that `truncated: true` and an amber "Showing partial data" note renders.
  - Suspected cause: per-invoice VAT rounding (`calcTotals`) cannot be pushed into SQL `groupBy`, so aggregation is done in TS over bounded rows.
  - Severity: low. Documented in README ("Dashboard & metrics"). At larger scale this moves to SQL aggregation or a materialized summary table.

## Day 14

- **Demo mode (new).** One-click "Try the demo" creates a temporary, isolated demo workspace (demo User + Organization, `isDemo: true`, `demoExpiresAt = now + TTL`) seeded with fake data via `buildDemoData`, then signs the visitor in through Auth.js Credentials and redirects to the org dashboard.
  - `src/lib/demo-data.ts` — `buildDemoData` (deterministic with seed/now) and `selectExpiredDemos` (pure, unit-tested).
  - `src/app/demo/actions.ts` — `startDemoAction` (rate limited 3/IP/hr + 60/hr global, active cap `DEMO_MAX_ACTIVE`, one transaction, signs in, redirects), `resetDemoAction` (OWNER, demo orgs only), `purgeExpiredDemos`.
  - `src/lib/demo-safety.ts` — `isDemoOrg`/`assertNotDemo`, enforced server-side.
  - Safety rules: no real Resend email from demo orgs (demo-mode message instead), Stripe checkout/portal blocked (`Billing is disabled in the demo`), public pay blocked for demo invoices + "Demo invoice" notice, demo size caps (100 clients / 200 invoices), visible non-dismissible demo banner ("Resets in {X} hours"), reset button + "Sign up for real" link.
  - Expiry/purge without cron: `purgeExpiredDemos` runs opportunistically at the start of each demo start (max 50 orgs) and via `npm run dev:purge-demos` (dry-run by default, `--yes` to delete). Never deletes non-demo data (asserts `isDemo` in WHERE clauses; unit-tested selection logic).
  - Env: `DEMO_ENABLED` (default "false"), `DEMO_MAX_ACTIVE` (default 30), `DEMO_TTL_HOURS` (default 24). Added to `.env.example` and `src/lib/env.ts`.
  - Schema migration `prisma/migrations/20261203000000_demo_workspaces` adds `isDemo` to User and Organization and `demoExpiresAt` to Organization, with indexes on `(isDemo)` and `(isDemo, demoExpiresAt)`. Applied to main Neon and the Neon test branch.
- **Demo data limits** — server-enforced max 100 clients and 200 invoices per demo org (friendly error; non-demo orgs unaffected).
- **Landing page (new)** — recruiter-friendly: hero with "Try the demo" (when enabled) / Log in / Register, 3-step "How it works", real-feature grid, text-only "Built with" strip, "Test mode, fake data" honesty note, footer with GitHub link and system status. Logged-in visitors see "Go to dashboard".
- **UI polish (new)** — loading skeletons (`src/components/Skeleton`, respects `prefers-reduced-motion`) for all dashboard segments; EmptyState/ErrorState; `global-error.tsx`, `error.tsx`, `not-found.tsx` at root, `[orgSlug]` and `invoice/[publicId]`; Toast component; accessibility pass (skip-to-content, one h1 per page, landmarks, focus rings, `aria-current`, labelled icon buttons, WCAG AA contrast, table `scope`); page titles `{Page} - {Org} - InvoiceFlow`; robots noindex for dashboard/invoice pages; favicon.
- **Layout test** — `tests/layout.spec.ts` now covers overview, invoices, invoices/new, invoices/[id], clients, clients/new, team, billing, settings and the public invoice page at 375/768/950/1280/1564/1920 px with seeded data: no horizontal overflow, correct content left edge, no element wider than the viewport, plus an axe check (no serious/critical violations).
  - Environmental caveat: `test:layout` starts `npm run dev` against the Neon test branch; page navigation can time out if Neon is slow or briefly unreachable (not run in CI; retry once).

