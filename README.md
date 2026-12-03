# invoiceflow

Multi-tenant B2B Invoice SaaS — Day 1 of a 15-day build.

## Stack

- Next.js 15 (App Router) + TypeScript + Tailwind CSS
- Prisma + PostgreSQL (Neon free tier)
- Auth.js (next-auth@beta) — Done
- Clients CRUD — Day 6
- Invoices + line items + GBP/USD/EUR + VAT — Day 7
- Invoice status lifecycle + email + timeline — Day 8
- @react-pdf/renderer invoice PDF generation — Day 9
- Stripe (test mode) — Day 10
- Stripe webhooks (plan sync) — Day 11
- Resend — Day 5
- Zod — Day 2
- Recharts — Day 12
- Vitest

Hosting: Vercel + Neon.

## Core multi-tenancy rule

Every tenant-owned table MUST have `orgId`, and every query MUST be filtered by `{ orgId }`.
A `requireOrg(slug)` tenant guard will be added on Day 4.

## Authentication

Built with Auth.js v5 (`next-auth@beta`) using the Credentials provider and JWT session strategy.

### Flow

1. User registers via `/register` — Zod validation, bcrypt hash (cost 12), user created, auto sign-in, redirect to `/dashboard`
2. User logs in via `/login` — Zod validation, `signIn("credentials", ...)`, generic error on failure, redirect to `/dashboard` or `callbackUrl`
3. User logs out via `/dashboard` — `signOut({ redirectTo: "/login" })`

### Architecture

- `src/lib/auth.config.ts` — Edge-safe config (pages, callbacks, session strategy). No Prisma, no bcrypt.
- `src/lib/auth.ts` — Full config spreading `authConfig`, adds Credentials provider with DB lookup + bcrypt compare. Lazy-loads `db` and `bcryptjs` inside `authorize()` for Edge safety.
- `src/lib/validators/auth.ts` — Zod schemas (`registerSchema`, `loginSchema`) shared client + server.
- `src/app/api/auth/[...nextauth]/route.ts` — NextAuth route handler (GET/POST).
- `src/middleware.ts` — Protects `/dashboard/:path*`. Redirects unauthenticated to `/login?callbackUrl=...`, redirects authenticated away from `/login` and `/register`.
- `src/app/(auth)/actions.ts` — Server actions: `registerAction`, `loginAction`, `logoutAction`.
- `src/types/next-auth.d.ts` — Module augmentation for `session.user.id`.

### Security decisions

- **Generic login error** — "Invalid email or password" for all failures, no user enumeration.
- **Password max length 72** — bcrypt limit. Cost 12. Hashes never returned or logged.
- **Timing-attack protection** — bcrypt.compare against a dummy hash when user doesn't exist.
- **Safe callbackUrl** — only relative paths starting with `/` allowed, preventing open redirect.
- **Email lowercased** everywhere.
- **Cookies are httpOnly** via Auth.js defaults.

Rate limiting, email verification, and password reset are out of scope for the MVP.

## Multi-tenancy

Every tenant-owned table (`Organization`, `Membership`, `Client`, `Invoice`, `InvoiceItem`, `Invitation`) MUST have `orgId`, and every query MUST be filtered by `{ orgId }`.

### Organization creation flow

1. User registers and lands on `/dashboard/new` (no orgs yet)
2. User submits organization name via Zod-validated form
3. Slug is auto-generated server-side from the name (lowercased, diacritics stripped, non-alphanumerics replaced with `-`, max 40 chars, reserved slugs avoided)
4. Organization + OWNER Membership are created in a single Prisma transaction
5. User is redirected to `/dashboard/<slug>`

### Slug rules

- Format: `^[a-z0-9]+(?:-[a-z0-9]+)*$`
- Reserved slugs: `new`, `api`, `login`, `register`, `logout`, `dashboard`, `invoice`, `invoices`, `clients`, `team`, `billing`, `settings`, `admin`, `app`, `www`, `auth`, `static`, `_next`, `public`, `help`, `support`
- Reserved or taken slugs get a random 4-char alphanumeric suffix appended (retry up to 5 times)

### Membership check

Every `/dashboard/[orgSlug]/**` page load and every server action verifies membership using `userId + slug` through the `requireOrg` tenant guard. Non-members get `404` (not `403`, so org existence is not revealed); members whose role is too low get `403`; unauthenticated users are redirected to `/login`. Layouts are not enough — Next.js layouts do not re-run on client navigation — so **every page and every server action calls the guard itself**.

### Last-used-org cookie

- Name: `last_org`, httpOnly, SameSite=Lax, secure in production, path `/`, 30 days
- Stores only the slug; never trusted — always re-verified against Membership before use
- `/dashboard` redirects to the last-used org if the user is a member, otherwise to the first org

Full `requireOrg(slug, minRole)` with RBAC (OWNER/MEMBER) and cross-tenant isolation tests come on Day 4.


## Tenant isolation & RBAC (Day 4)

### Three layers

1. **Middleware auth** (`src/middleware.ts`) — redirects unauthenticated requests away from `/dashboard/*`, and authenticated users away from `/login` and `/register`. It only knows "signed in or not".
2. **`requireOrg(slug, minRole?)` guard** on every page and server action — verifies the user's membership from the database on every request (never from the JWT or a cookie; the `last_org` cookie is a hint only) and enforces:
   - non-member → `404` (`notFound()`, org existence is never revealed),
   - member whose role is too low → `403` ("You do not have permission to view this page", rendered by the `<Forbidden>` component with a link back to the org overview),
   - unauthenticated → redirect to `/login`.
   Since Next.js layouts do not re-run on client-side navigation, **every page and every server action calls the guard itself**.
3. **`tenantDb(orgId)`** (`src/lib/tenant-db.ts`) — tenant-scoped Prisma wrapper. It auto-scopes `Client`, `Invoice`, `Invitation` and `Membership` for reads and writes (`orgId` is AND-ed into every `where`; a conflicting caller-supplied `orgId` throws; `data.orgId` is forced on create), and scopes `InvoiceItem` through its invoice relation (`where: { invoice: { orgId } }`). `Organization` and `User` are not scoped here: Organization is the tenant root itself (it has no `orgId` column), and User is global (one user can hold memberships in many orgs).

Raw `db` (from `src/lib/db.ts`) is only used for auth, organization creation, and the public invoice page.

### Roles and permissions

| Permission | Minimum role |
|---|---|
| `invoice:read`, `invoice:write`, `client:read`, `client:write`, `team:read` | MEMBER |
| `invoice:delete` | OWNER |
| `org:update`, `org:delete`, `team:invite`, `team:remove`, `team:change-role`, `billing:manage`, `client:delete` | OWNER |

### 404 vs 403 policy

- **Non-member** → 404. Never reveal that the org exists.
- **Member, role too low** → 403. Clear "You do not have permission to view this page" UI.
- **Unauthenticated** → redirect to `/login`.

### How I prove isolation

Integration tests (`src/tests/integration/isolation.test.ts`, 12 cases) run against an isolated Neon `test` branch:

1. `resolveOrgAccess` returns `not_member` for a user on an org they don't belong to, for a user with no memberships, and for invalid slug formats; the same for user D on both orgs.
2. `resolveOrgAccess(C, orgA, "OWNER")` returns `forbidden`; with `"MEMBER"` it returns ok with role MEMBER; A as OWNER returns ok.
3. Denied results contain no org data (no `org` key at all).
4. `tenantDb(orgA.id).client.findMany()` and `.invoice.findMany()` return only Org A's rows.
5. `findUnique`/`findFirst`/`count` with Org B's ids return null/null/0 through `tenantDb(orgA.id)`.
6. Cross-tenant `update`/`updateMany`/`delete`/`deleteMany` through `tenantDb(orgA.id)` targeting Org B's rows affect nothing (throw or 0 rows), and the Org B rows are verified unchanged via raw `db`.
7. `create` through `tenantDb(orgA.id)` with `data.orgId = orgB.id` throws; without `orgId` it is forced to Org A.
8. `InvoiceItem` access through `tenantDb(orgA.id)` never returns Org B's items (scoped through the invoice relation).
9. Invoice `number` is unique per org (`@@unique([orgId, number])`): the same number in two orgs is allowed, a duplicate within one org is rejected.
10. Deleting an `Organization` cascades its memberships, clients, invoices and items without touching the other org.
11. `updateOrgNameAction` (with `@/lib/auth` and `next/cache` mocked): OWNER succeeds and only the name changes (slug unchanged); MEMBER gets `FORBIDDEN` with the DB unchanged; non-member gets `NOT_FOUND`; unauthenticated gets `UNAUTHENTICATED`; a forged hidden `orgId` field is ignored.
12. One user cannot have two memberships in one org (`@@unique([userId, orgId])`).
13. Invite flow: OWNER creates an invite — row exists, stored `token` is a SHA-256 hash (not the raw link token), expiry is ~7 days, org id comes from the guard.
14. MEMBER calling `createInviteAction` gets `FORBIDDEN` with no row created; non-member gets `NOT_FOUND`; unauthenticated gets `UNAUTHENTICATED`.
15. A forged `orgId` field in formData is ignored — the org id always comes from `requireOrgAction`.
16. Inviting an email that is already a member is rejected; inviting the same email twice leaves exactly ONE pending invite (old token replaced, old token no longer valid).
17. Pending cap of 20 per org is enforced.
18. Org A's OWNER cannot revoke or resend Org B's invitation (`NOT_FOUND`, Org B's row unchanged via raw `db`).
19. Revoke by the right owner deletes the row; the old link then shows invalid.
20. Accept happy path: matching email (different case) accepts, `Membership` created with the invited role, `acceptedAt` set, redirect target is the org slug.
21. Accept with a different email is rejected, no `Membership` created, `acceptedAt` still null.
22. Accept an expired invite is rejected; accept an already accepted invite is rejected; accept a revoked invite is rejected.
23. Already a member accepting: no duplicate membership, existing role is not changed (e.g. an OWNER accepting a MEMBER invite stays OWNER).
24. Concurrency: two simultaneous `acceptInviteAction` calls for the same invite produce exactly one acceptance and exactly one `Membership`, no unhandled error.
25. A user accepting an invite for Org B gains NO access to Org A (`resolveOrgAccess` still returns `not_member`).
26. Email sender failure: invitation is still created, result contains `emailSent: false` with the one-time link.

### Dashboard & metrics (Day 13)

Integration tests (`src/tests/integration/dashboard.test.ts`, 12 cases) run against an isolated Neon `test` branch:

27. Org A's KPIs equal hand-computed expected integers (computed in the test from the seeded items via `calcTotals`), including a rounding-sensitive invoice (subtotal 1005 at 20% → total 1206).
28. Tenant scoping: Org A's KPIs/chart never include Org B's rows even when Org B has a 999,999 GBP paid invoice in the same currency; Org B sees only its own.
29. Per-currency separation: GBP numbers exclude USD/EUR rows; `?cur=GBP|USD|EUR` switches the data; an invalid `cur` falls back to the default; `pickDefaultCurrency` prefers the org's `defaultCurrency` when it has data, else the most active currency.
30. Revenue buckets by `paidAt`: an invoice created long ago but paid this month counts this month; an invoice created this month but paid last month counts last month.
31. Lifecycle: marking SENT PAID moves Pending→Revenue; reverting PAID→SENT (OWNER) moves it back; an overdue invoice marked paid leaves Overdue.
32. Month boundaries: paid at 2026-11-30T23:59:59Z vs 2026-12-01T00:00:00Z land in different buckets; year rollover works; the chart always has exactly 12 ordered buckets.
33. Overdue boundary: due yesterday = Overdue, due today = Pending; a PAID invoice with a past due date is never Overdue; DRAFT never counts.
34. Guard: MEMBER of A can load the dashboard; non-member gets NOT_FOUND/404 with no data; unauthenticated redirects to /login.
35. Empty org: zeros, no crash, 12 zero chart buckets.
36. `DASHBOARD_MAX_ROWS` cap: with the cap lowered, `truncated` is true and numbers are computed from the returned rows only; no crash.
37. Overview counts row (Members, Pending invites, Clients, Invoices) stays tenant-scoped (regression).

### Invoice PDF (Day 9)

29. OWNER and MEMBER of Org A can GET `/dashboard/orgA/invoices/<id>/pdf`: 200 `Content-Type: application/pdf`, body starts with `%PDF-`, size > 1 KB, `Content-Disposition: attachment; filename="INV-NNNN.pdf"`; `?inline=1` switches to `inline`, any other `?inline=` value is ignored.
30. Unauthenticated → 401 `{ error: "UNAUTHENTICATED" }`; stale session (user deleted) → 401; non-member → 404 `{ error: "NOT_FOUND" }` (same body as a nonexistent invoice id — org existence is never revealed); Org A user requesting Org B's invoice id → 404, no data.
31. Forged `orgId`/`total`/`currency`/`status` query parameters change nothing — only the org slug and invoice id from the URL path are used.
32. DRAFT, SENT, PAID and OVERDUE (SENT with past due date) invoices all render.
33. A 50-item invoice renders multi-page (>1 `/Type /Page` in the PDF buffer); the table header repeats and rows never split across pages.
34. Per-currency invoices (GBP/USD/EUR) render; the formatted total matches `formatMoney(calcTotals(...).total, currency)`.
35. Rate limit: 30 PDF downloads per user per minute; the 31st gets 429 with `Retry-After`.
36. Mocking `renderToBuffer` to throw returns 500 `{ error: "PDF_FAILED" }` with no stack trace in the body.
37. Settings billing details: OWNER updates succeed (only `legalName`/`address`/`vatNumber`/`contactEmail`/`phone` change); MEMBER gets `FORBIDDEN`; non-member gets `NOT_FOUND`; a forged `orgId` in formData is ignored; invalid VAT/email rejected.
38. Another org's billing details (legal name, address) never appear in Org A's PDF model or rendered PDF.

### Clients (Day 6)

27. `createClientAction` (with `@/lib/auth` and `next/cache` mocked): OWNER and MEMBER can create a client; the row's `orgId` comes from the guard; a forged hidden `orgId` field is ignored.
28. Non-member gets `NOT_FOUND`, unauthenticated gets `UNAUTHENTICATED`, nothing is created.
29. List/search/pagination through `tenantDb(orgA.id)` returns only Org A's clients; searching for a name that exists only in Org B returns 0.
30. Search is case-insensitive and matches name or email; pagination math (page 2, clamp page 999) is correct.
31. `updateClientAction` ignores a forged `id`/`orgId`; an Org A member updating Org B's client gets `NOT_FOUND` and Org B's row is unchanged (verified via raw `db`).
32. `deleteClientAction`: MEMBER gets `FORBIDDEN` and the row stays; OWNER deletes; Org A's OWNER deleting Org B's client gets `NOT_FOUND` and the row stays.
33. Deleting a client that has invoices returns `HAS_INVOICES` with the right count and the row stays (raw `db` used to seed invoices).
34. Duplicate email in the same org returns the non-blocking warning unless `confirmDuplicate=true`; the same email in a different org gives no warning.
35. `getClientForOrg(ctx, id)` returns null for another org's client id.
36. Overview `clients` count is tenant-scoped after creating clients in both orgs.

### Invoice lifecycle (Day 8)

37. OWNER and MEMBER can send a DRAFT invoice: status SENT, `sentAt` set, `emailCount` 1, SENT + EMAIL_SENT events, the mocked email received the STORED client email (not anything from formData) and server-computed totals.
38. A forged `to`/`recipient`/`orgId`/`status`/`total` in formData is ignored.
39. Non-member gets NOT_FOUND, unauthenticated gets UNAUTHENTICATED, nothing changes; Org A user sending Org B's invoice gets NOT_FOUND and Org B's row and events are unchanged (verified with raw `db`).
40. Email failure: status stays DRAFT, EMAIL_FAILED event written, result has `canMarkSentAnyway`; then `markSentAnyway=true` moves it to SENT with `emailCount` 0.
41. Sending a non-DRAFT invoice (SENT, PAID) returns NOT_SENDABLE; sending an invoice with zero subtotal is rejected.
42. Rate limit: a second send/resend within 60 seconds is refused; the cap of 10 emails per invoice is enforced.
43. Concurrency: two simultaneous send calls on the same DRAFT produce exactly one transition, one SENT event, no unhandled error; two simultaneous mark-paid calls produce one PAID event.
44. Mark paid: MEMBER marks a SENT invoice PAID with date and note; `paidAt` stored as the given date; a DRAFT cannot be marked paid; a future paidDate and a date before issueDate are rejected.
45. `markInvoicePaid` is idempotent (called twice: one PAID event, `alreadyPaid: true` the second time) and works with `source: "stripe"` without an actor.
46. Revert: MEMBER gets FORBIDDEN and nothing changes; OWNER reverts PAID -> SENT, `paidAt` cleared, REVERTED event; reverting a non-PAID invoice is refused.
47. Edit and delete rules from Day 7 still hold for SENT/PAID (NOT_EDITABLE, NOT_DELETABLE) after the lifecycle work.
48. Computed OVERDUE: a SENT invoice with a past due date has `displayStatus` OVERDUE and appears in the overdue filter and tab count; marking it paid removes it; a PAID invoice with a past due date is never overdue.
49. `tenantDb(A).invoiceEvent` never returns or creates events for Org B; a `create` with a different orgId throws; events list for an invoice is ordered newest first.
50. Resend email action: works only for SENT, bumps `emailCount`, no status change, writes an event; fails for DRAFT and PAID.
51. Status tab counts and the Overview "Outstanding"/"Overdue" numbers are tenant-scoped (Org A never includes Org B's rows) and per-currency sums are exact integers.

### Invitations (Day 5)

#### Flow diagram (ASCII)

```
Owner (Org A)
   |
   |-- Invite teammate (email + role)  --->  createInviteAction
   |                                               |
   |                                               v
   |                                       Store token hash (SHA-256)
   |                                               |
   |                                               v
   |                                       Send email via Resend
   |                                               |
   |                                               v
   |                                      Invitee clicks link
   |                                               |
   |                                               v
   |                                      /invite/{rawToken}
   |                                               |
   +-- Logged out? ---> Login/Register ---> callbackUrl=/invite/{token} ---+
   |                                               |
   |-- Logged in, wrong email? ---> Mismatch page (masked email, Logout)
   |                                               |
   |-- Logged in, matching email? --> Accept button --> acceptInviteAction
   |                                               |
   |                                               v
   |                                       Transaction: mark accepted + create Membership
   |                                               |
   |                                               v
   |                                       Redirect to /dashboard/{org.slug}
```

#### Token security

- `generateInviteToken()` creates a random 32-byte token (`crypto.randomBytes`, base64url).
- Only the SHA-256 hash is stored in `Invitation.token`. The raw token exists only in the emailed link and in the one-time "copy link" result returned to the owner right after creation.
- A DB leak does not leak usable invite links.
- Acceptance hashes the incoming token and compares against the stored hash.

#### Expiry

- Invitations expire 7 days after creation (`INVITE_TTL_MS`).
- An expired invite cannot be accepted.

#### Accept rules

- The user must be logged in AND their account email (lowercased) must equal the invitation email (lowercased).
- Mismatch shows a clear message with the invited email masked (e.g. `j***@gmail.com`), a Logout button, and no org data beyond the org name.
- Single-use, expired, revoked, and already-member cases each get a clear, friendly page.
- Already a member: no duplicate membership, existing role is not changed.

#### Race safety

- Acceptance runs in ONE `db.$transaction`:
  1. `updateMany({ where: { id, acceptedAt: null, expiresAt: { gt: now } }, data: { acceptedAt: now } })` — if count is 0, abort as "no longer valid".
  2. Create the `Membership`. If a `Membership` already exists (Prisma `P2002`), treat as success without changing the existing role.
- Two simultaneous accepts produce exactly one acceptance and exactly one `Membership`.

#### Revoke / Resend

- **Revoke** = delete the `Invitation` row (scoped by org via `tenantDb`). Cross-org revoke is impossible — an id from another org affects nothing (`NOT_FOUND`).
- **Resend** = delete the old pending invite for that email, create a fresh one (new token, new expiry), then send again. Returns the new one-time link.

#### One pending invite per (org, email)

- Enforced in code (no unique index): creating an invite for an email that already has a pending one replaces it.
- Refuse to invite an email that already belongs to a member of the org.
- Cap: 20 pending invites per org.

#### Email delivery

- Uses the `resend` package with a lazy-created client (builds and tests don't need `RESEND_API_KEY`).
- `from` comes from `EMAIL_FROM` (default `InvoiceFlow <onboarding@resend.dev>`).
- If `RESEND_API_KEY` is empty (dev), sending is skipped and the one-time link is returned.
- If Resend fails, the invite is kept and `{ ok: false, error }` is returned plus the one-time link so the owner can copy and share it manually.
- The success state always shows the one-time link in a read-only input with a Copy button, even when the email was sent.

#### Resend onboarding sender limitation

With the default sender `onboarding@resend.dev`, Resend's free tier only delivers to the email address of your Resend account, unless you verify your own domain. So:
- **Real-email testing**: invite your own Resend account email and check your inbox (and spam folder).
- **Fake-email testing**: use the copy-link fallback — the link is shown in the success state even when sending is skipped or fails.

For production, verify your own domain in Resend and set `EMAIL_FROM` to your verified domain address.

#### Environment variables

| Variable | Description |
|---|---|
| `RESEND_API_KEY` | Resend API key (required for email delivery; dev fallback skips sending) |
| `EMAIL_FROM` | Sender address (default: `InvoiceFlow <onboarding@resend.dev>`) |
| `AUTH_URL` | Base URL for invite links (must be set to the live URL on Vercel) |

Vercel: `AUTH_URL` must be set to your live production URL (e.g. `https://invoiceflow.vercel.app`) so invite links point to the correct host.

#### Raw `db` exception

`src/lib/tenant-db.ts` top-of-file comment lists "public invite acceptance" as an allowed exception for raw `db`, since looking up an invitation by token is inherently cross-tenant.

#### Clients (Day 6)

**Fields.** `Client` has `id`, `orgId`, `name`, `email`, optional `phone`, `vatNumber`, `address`, `notes`, plus `createdAt`/`updatedAt`. Email is not unique (two orgs may reuse it); a duplicate email within the same org is a non-blocking warning that can be overridden with `confirmDuplicate`.

**Search / pagination.** `/dashboard/[orgSlug]/clients` supports `?q=` (case-insensitive match on name or email, max 100 chars), `?page=` (default 1, clamped to the valid range, 10 per page), and `?sort=name|created` with `?dir=asc|desc` (whitelisted). Table columns: Name, Email, Phone, Invoices count, Created, Actions. Empty states cover "no clients yet" and "no results".

**Delete policy.** Only an OWNER can delete a client (`client:delete`). A client that has invoices cannot be deleted and returns a friendly `HAS_INVOICES` error ("This client has N invoices. Delete or reassign them first."); Prisma `P2003` is caught as the same error for race safety.

**Permissions.** `client:read` (MEMBER), `client:write` (MEMBER), `client:delete` (OWNER). Every page and server action calls the guard itself; all queries go through `tenantDb(ctx.org.id)`. Another org's client id returns `notFound()`/`NOT_FOUND`.

### Invoices (Day 7)

**Overview.** `/dashboard/[orgSlug]/invoices` lists invoices for the caller's org only, with search (`?q=` matches invoice number or client name, case-insensitive), status filtering (All / Draft / Sent / Paid / Overdue; OVERDUE is computed as `status = SENT` and `dueDate < today`), pagination, and sorting by number / issue date / due date. The overview statcard shows the tenant-scoped invoice count.

**Fields.** `Invoice` has `id`, `publicId`, `orgId`, `clientId`, `number` (unique per org via `@@unique([orgId, number])`), `status` (`DRAFT`|`SENT`|`PAID`), `currency` (`GBP`|`USD`|`EUR`), `vatBps` (basis points, 0–10000), `issueDate`, `dueDate`, `paidAt`, `notes`, `createdAt`/`updatedAt`. `InvoiceItem` has `id`, `invoiceId`, `description`, `quantity`, `unitAmount` (minor units), `position`.

**Money.** All amounts are integer minor units (pence/cents); no floats anywhere. VAT is calculated ONCE on the invoice subtotal, rounded half-up with integer math: `vat = floor((subtotal * vatBps + 5000) / 10000)` (e.g. 999 at 20% → 200). `src/lib/money.ts` exports `parseMoneyToMinor`, `parsePercentToBps`, `calcTotals`, `formatMoney`, `formatBps`, `minorToInputString` and date helpers (`parseDateOnly`, `toDateInputValue`, `addDays`, `startOfTodayUTC`) with full unit-test coverage (`src/tests/money.test.ts`).

**Validation.** `src/lib/validators/invoice.ts` parses form submissions (client, currency, VAT %, issue/due dates, line items as JSON) without trusting client-supplied totals. The server recomputes subtotal/VAT/total from quantity × unitAmount. Enforced server-side limits: 1–50 line items, quantity 1–10,000, unit amount ≥ 0 and ≤ ~£/€/$999,999.99, VAT 0–100%, due date ≥ issue date, non-zero subtotal, no impossible calendar dates (e.g. 2026-02-30).

**Actions.** `createInvoiceAction`, `updateInvoiceAction`, `deleteInvoiceAction` (`src/app/dashboard/[orgSlug]/invoices/actions.ts`). Every action scopes through `tenantDb(ctx.org.id)`; the org id never comes from form data. Invoice numbers are allocated atomically in a transaction (`Organization.nextInvoiceNumber` incremented, then Invoice + items created). Only `DRAFT` invoices can be edited or deleted; edits replace all items atomically and conditionally update the header so a concurrent status change is never overwritten. `invoice:delete` is OWNER-only.

**Pages.** `/dashboard/[orgSlug]/invoices` (list), `/new` (create), `/[invoiceId]` (view), `/[invoiceId]/edit` (edit drafts only). Line items are editable with a live totals preview labelled "the server recalculates". Delete shows an accessible confirmation dialog. Currency and VAT quick-picker buttons are provided.

**Dev seed.** `npm run dev:seed-invoices -- <orgSlug> <count>` creates draft invoices with line items (refuses production and unverified DB hosts).

**Tests.** `src/tests/integration/invoices.test.ts` (14 cases) cover create/edit/delete, org isolation, computed OVERDUE, pagination/sorting, forged-field rejection, invalid-input rejection, VAT/currency handling, and sequential per-org numbering. `src/tests/invoice-validators.test.ts` covers the validators.

### Invoice lifecycle (Day 8)

**State model.** Stored statuses are `DRAFT`, `SENT`, `PAID`. `OVERDUE` is **never stored** — it is computed by `displayStatus` (SENT and `dueDate < start of today UTC`). The enum value `OVERDUE` is kept for compatibility but never written.

```
  DRAFT ──send──▶ SENT ──mark paid──▶ PAID
    ▲                │                  │
    │                │                  │
    └────────────────┴────revert────────┘
         (OWNER only, clears paidAt)
```

**Allowed transitions** (pure table in `src/lib/invoice-status.ts`, unit-tested):

| From | To | Action | Who |
|---|---|---|---|
| DRAFT | SENT | Send invoice | MEMBER |
| SENT | PAID | Mark as paid | MEMBER |
| PAID | SENT | Mark as unpaid (revert) | OWNER |

Nothing else is allowed (no SENT→DRAFT, no DRAFT→PAID).

**Concurrency control.** Every transition is applied with a **conditional update** (`updateMany({ where: { id, status: <expected from-status> } })`). If `count === 0`, someone else changed the invoice concurrently, and the result is `STALE_STATUS` with a friendly "This invoice was just updated, please refresh" message. Two simultaneous sends or mark-paid calls produce exactly one transition and one event — no locks needed.

**Idempotent `markInvoicePaid`.** If the invoice is already PAID, `markInvoicePaid` returns `{ ok: true, alreadyPaid: true }` without writing a second PAID event. Day 11's Stripe webhook reuses this function, so a duplicate webhook delivery is safe.

**Event log.** Every invoice has an activity timeline (`InvoiceEvent` table) with events: `CREATED`, `SENT`, `EMAIL_SENT`, `EMAIL_FAILED`, `PAID`, `REVERTED`. Events are tenant-scoped through `tenantDb(orgId)` and store only small non-sensitive meta (e.g. masked email `m***@x.com`, payment source). Never tokens, full email bodies, or secrets.

**Email rules.**
- The **recipient is always the stored client email** loaded server-side — never accepted from the form (prevents using the app as a spam relay).
- Totals and amounts in emails are **recomputed server-side** with `calcTotals`; nothing from the client. Integer minor units, no floats.
- All dynamic values in the email HTML are **escaped**.
- `replyTo` is the sending user's email, so the client's reply reaches the person who sent it.
- Subject: `Invoice INV-0012 from {orgName}`.
- Rate limit: refuse if `lastEmailedAt` is within the last 60 seconds, and cap `emailCount` at 10 per invoice.
- On email failure, the status stays DRAFT, an `EMAIL_FAILED` event is written, and the UI offers "Mark as sent anyway (I will share it manually)".
- In development with an empty `RESEND_API_KEY`, sending is skipped and `{ ok: true, skipped: true }` is returned.

**Public link flag.** `PUBLIC_INVOICE_LINK_ENABLED = true` in `src/lib/email-templates.ts`. When true, the email includes a link to the public invoice page at `${AUTH_URL}/invoice/${publicId}` (Day 12). When false, the email contains NO link.

**Resend onboarding sender limitation.** With the default sender `onboarding@resend.dev`, Resend's free tier only delivers to the email address of your Resend account, unless you verify your own domain. So real-email tests must use your own Resend account email as the client email. For production, verify your domain in Resend and set `EMAIL_FROM` to your verified domain address.

**Pages & UI.**
- Invoice detail page: DRAFT shows "Send invoice" (dialog with recipient read-only, "Send by email" checkbox, optional message, summary); SENT shows "Mark as paid" and "Resend email"; PAID shows a green "Paid on {date}" banner and OWNER-only "Mark as unpaid".
- Status badge uses `displayStatus`; OVERDUE shows "X days overdue" (integer math on UTC dates) with a red banner.
- Activity timeline card shows events newest first with actor name.
- Invoices list has status tabs (All / Draft / Sent / Paid / Overdue) with counts per tab computed via `tenantDb` (one grouped query, computed overdue counted correctly).
- Overview has "Outstanding" (sum of SENT totals per currency, shown separately per currency) and "Overdue" (count) stat cards.

**Dev seed.** `npm run dev:seed-invoices -- <orgSlug> <count> --statuses` creates invoices with a mix of DRAFT/SENT/PAID statuses and matching events (CREATED, SENT, PAID) so the timeline and status tabs show data.

**Tests.** `src/tests/integration/invoice-lifecycle.test.ts` (15 cases) cover send/resend/mark-paid/revert, concurrency, idempotency, rate limiting, email failure fallback, forged-field rejection, computed OVERDUE, tenant-scoped events, and per-currency Outstanding sums. `src/tests/invoice-status.test.ts` covers the transition table. `src/tests/email-templates.test.ts` covers HTML escaping, amounts, and the no-link flag. `src/tests/status-validators.test.ts` covers send/mark-paid form validation.

### Invoice PDF (Day 9)

**Architecture.** Three layers, each with a single responsibility:

1. **`src/lib/invoice-pdf-model.ts`** — Pure builder (`buildInvoicePdfModel`). Takes already-guarded org/client/invoice rows, returns ONLY preformatted display strings. No React, no DB, no business logic beyond formatting. Amounts are recomputed server-side with `calcTotals` from stored items — nothing from the client is trusted. All text is sanitized (control chars, zero-width chars, absurd whitespace, hard-capped lengths). Filename is built only from the invoice number (`^INV-\d{4,}\.pdf$`), never from client/org names.
2. **`src/lib/pdf/InvoiceDocument.tsx`** — React-PDF component. A4, professional layout: seller block + INVOICE title, status label (PAID stamp / DRAFT / OVERDUE), Bill to, dates, line items table with repeating header, subtotal/VAT/total block, notes, footer with page numbers. Noto Sans (OFL) bundled under `src/assets/fonts/` and registered via `Font.register` with a filesystem path — no network font fetching at runtime.
3. **`src/app/dashboard/[orgSlug]/invoices/[invoiceId]/pdf/route.ts`** — Guarded route handler. `GET` only; `runtime: "nodejs"`, `dynamic: "force-dynamic"`. Guard runs itself (`getSessionUser` → `resolveOrgAccess` with `invoice:read`), invoice loaded through `tenantDb(ctx.org.id)` with items+client (404 = same for missing and foreign), org billing details via `db.organization.findUnique` with a select (Organization is the tenant root, not `tenantDb`-scoped). Renders with `renderToBuffer`, returns `Response` with `Content-Type: application/pdf`, `Content-Disposition: attachment/inline (?inline=1 whitelist)`, `Cache-Control: private, no-store`, `X-Content-Type-Options: nosniff`, `Content-Length`. Rate limit: 30 downloads/user/min (429 + `Retry-After`). Errors → 500 `PDF_FAILED` with no stack trace. DRAFT invoices downloadable.

**Why the model is separate and pure.** The PDF must never disagree with the screen. By recomputing amounts with `calcTotals` + `formatMoney` on the server from stored items, and formatting dates/addresses through shared helpers, the PDF and the UI always show identical numbers. A pure, unit-tested model means the formatting logic can be tested without a database or React renderer.

**Rate limit.** In-memory sliding window (30/user/min). Production should use Redis/Upstash.

**Headers.** `Cache-Control: private, no-store`, `X-Content-Type-Options: nosniff`. `X-Frame-Options: DENY` (from global headers) only affects iframes; opening `?inline=1` in a new tab works fine. PDFs are never embedded in iframes.

**401 / 404 / 403 policy.** Unauthenticated → 401 `UNAUTHENTICATED`. Non-member or cross-org → 404 `NOT_FOUND` (identical body to a missing invoice — org existence is never revealed). Member with insufficient role → 403 `FORBIDDEN`.

**Tests.** `src/tests/invoice-pdf-model.test.ts` (pure model, 17 cases) and `src/tests/integration/invoice-pdf.test.ts` (10 integration cases on Neon `test` branch) cover totals/rounding, currency formatting, multi-page, control-character stripping, filename regex, 401/404/403 policy, forged query params, rate limiting, renderer failure, billing-details settings, and cross-org non-leakage.


| Script | Description |
|---|---|
| `npm test` | Unit tests (Vitest, no database, fast) |
| `npm run test:integration` | Cross-tenant isolation tests on the Neon `test` branch |

### Neon `test` branch

Integration tests run against an isolated Neon branch named `test`. `TEST_DATABASE_URL` (pooled) and `TEST_DIRECT_URL` (direct) live in `.env` (both are listed with empty values in `.env.example`); the branch is migrated separately, and the integration setup points the app's `db` at it before `@/lib/db` is imported. It aborts if `TEST_DATABASE_URL` is missing or equals `DATABASE_URL`/`DIRECT_URL`.

### Dev-only helper: `dev:add-member`

Invites are a Day 5 feature. To exercise RBAC locally without them, `scripts/dev-add-member.ts` creates or updates a membership:

```powershell
npm run dev:add-member -- test2@example.com acme-ltd MEMBER
```

It refuses to run when `NODE_ENV === "production"` or when the `DATABASE_URL` host is not localhost/127.0.0.1 or a `*.neon.tech` host. It prints only what it did, never secrets.


## Architecture diagram

```
Browser
  |
  v
Next.js (App Router)
  - UI pages
  - Server Actions
  - API routes (/api/health, /api/webhooks/stripe)
  |
  v
requireOrg(slug) tenant guard  (Day 4)
  |
  v
Prisma Client (driver adapter: @prisma/adapter-pg)
  |
  v
PostgreSQL (Neon)

Side services:
  - Stripe (payments, webhooks)
  - Resend (transactional email)
```

## Setup instructions

### Prerequisites

- Node.js 20+ (`node --version`)
- npm (`npm --version`)
- Git (`git --version`)

### 1. Clone and install

```powershell
git clone https://github.com/the-abrar/invoiceflow.git
cd invoiceflow
npm install
```

### 2. Environment variables

Copy `.env.example` to `.env` and fill in the values:

```powershell
Copy-Item .env.example .env
```

Then edit `.env` with:

| Variable | Description |
|---|---|
| `DATABASE_URL` | Neon pooled connection string (app runtime) |
| `DIRECT_URL` | Neon direct connection string (Prisma migrations) |
| `AUTH_SECRET` | Random string (generate with `npx auth secret`) |
| `NEXTAUTH_URL` | `http://localhost:3000` |
| `AUTH_URL` | Base URL for auth and invite links (must be set to the live URL on Vercel) |
| `STRIPE_SECRET_KEY` | Stripe test mode secret key (`sk_test_...`). Live keys (`sk_live_*`) are refused — this project runs in Stripe test mode only. |
| `STRIPE_PRO_PRICE_ID` | Stripe Price id for the Pro plan (created by `npm run stripe:setup`). Required only when a billing action runs. |
| `STRIPE_WEBHOOK_SECRET` | Stripe webhook secret (Day 11) |
| `RESEND_API_KEY` | Resend API key (Day 5 — invitation emails) |
| `EMAIL_FROM` | Sender address for outbound email (default: `InvoiceFlow <onboarding@resend.dev>`) |
| `AUTH_TRUST_HOST` | `true` for Vercel deployment |

### 3. Database

```powershell
npm run db:generate
npm run db:migrate
```

### 4. Run locally

```powershell
npm run dev
```

Open http://localhost:3000 — the landing page shows system status via a server-side DB health check.

### 5. Prisma Studio

```powershell
npm run db:studio
```

Open http://localhost:5555 and confirm all 8 tables exist: `User`, `Organization`, `Membership`, `Invitation`, `Client`, `Invoice`, `InvoiceItem`, `InvoiceEvent`.

## Vercel deployment

1. Import `github.com/the-abrar/invoiceflow` under your **personal** Vercel account. Framework preset: Next.js.
2. Add environment variables from your `.env` (do not paste values in chat):
   - `DATABASE_URL` (pooled, main Neon branch)
   - `DIRECT_URL` (main branch)
   - `AUTH_SECRET`, `AUTH_URL` (set `AUTH_URL` to the live URL after the first deploy, then redeploy)
   - `AUTH_TRUST_HOST=true`
   - `RESEND_API_KEY`
   - `EMAIL_FROM`
   - `STRIPE_SECRET_KEY` (must be a Stripe **test** key `sk_test_...` — live keys are refused by the app) and `STRIPE_WEBHOOK_SECRET` (Day 11). `STRIPE_PRO_PRICE_ID` is set locally by `npm run stripe:setup` (Day 10) and added here too.
3. Do NOT add `TEST_*` variables.
4. `postinstall` runs `prisma generate`; the build does not need a DB connection.
5. The PDF route works on Vercel: `@react-pdf/renderer` is externalized via `serverExternalPackages`, fonts are traced via `outputFileTracingIncludes`, and the route uses the `nodejs` runtime.
6. After the first deploy, set `AUTH_URL` to your live URL and redeploy.
7. Verify the production DB is the **main** Neon branch with all migrations applied (`prisma migrate deploy` against the main DATABASE_URL).

Live URL: `https://invoiceflow.vercel.app` (placeholder — update after first deploy)

## Design decisions

- **Money stored as integer minor units** (pence/cents), never floats — avoids rounding errors.
- **Invoice number unique per org** via `@@unique([orgId, number])`.
- **`publicId` separate from internal `id`** — internal IDs are never exposed in public links.
- **Stripe IDs unique** (`@unique`) so webhook retries can't double-process.
- **`OVERDUE` is computable** (`status = SENT && dueDate < now()`) rather than stored.
- **Prisma 7.10.1** with driver adapter (`@prisma/adapter-pg`) for serverless/Vercel compatibility. Schema URL moved to `prisma/prisma.config.ts` per Prisma 7.10+ requirements.
- **Prisma singleton** cached on `globalThis` only in non-production to prevent multiple clients during hot reload.

## Interview talking points

- **Why conditional updates instead of locks?** A conditional `updateMany({ where: { id, status: <expected> } })` is atomic at the database level. If two requests race, only one matches the expected status and updates the row; the other gets `count: 0` and returns `STALE_STATUS`. This avoids holding locks, works across serverless instances, and requires no coordination layer.
- **Why compute OVERDUE instead of storing it?** An invoice's overdue status depends on the current date, which changes every day. Storing it would require a cron job to flip statuses at midnight (which we explicitly don't want on Day 8). Computing it on read (`status = SENT && dueDate < today`) is always correct, needs no background job, and keeps the stored status enum clean.
- **Why is the recipient never taken from the client?** If the form could specify the recipient email, anyone with an account could use the app as a spam relay (send arbitrary content to arbitrary addresses). Loading the recipient from the stored client record server-side means the sender can only email their own clients, and the address is always the one on file.
- **Why is `markInvoicePaid` idempotent?** Payment webhooks (Stripe, Day 11) can be delivered more than once. If the function wrote a PAID event every time, a duplicate webhook would create duplicate events and potentially double-count. Returning `{ ok: true, alreadyPaid: true }` on the second call makes retries safe.
- **Why integer minor units?** Floating-point arithmetic can't represent all decimal values exactly (0.1 + 0.2 ≠ 0.3). Storing and computing in integer pence/cents avoids rounding errors entirely, which matters for financial data.

### Dashboard & metrics talking points

- **Why compute dashboard totals with `calcTotals` per invoice instead of SQL `groupBy`?** VAT is rounded once per
  invoice subtotal (half-up, integer math). SQL `groupBy` can't reproduce that per-invoice rounding, so the dashboard
  recomputes each invoice's total in TypeScript over bounded tenant-scoped rows. This guarantees dashboard numbers
  exactly match the invoice page and PDF.
- **Why bucket PAID revenue by `paidAt` (payment date) rather than `createdAt` or `issueDate`?** Revenue represents
  money actually received. Bucketing by `createdAt` would misattribute a payment to the wrong month when an invoice is
  issued in one month and paid in another. `paidAt` keeps revenue and the bank reconciliation aligned.
- **Why never mix currencies in one number?** GBP, USD and EUR are distinct money. Summing them would be meaningless
  and would silently misstate totals. Every KPI is computed per currency, and the page shows one currency at a time.
- **Why is OVERDUE computed on read instead of stored?** Overdue depends on today's date, which changes daily. Storing
  it would need a cron job to flip statuses at midnight; computing it (`status = SENT && dueDate < today`) is always
  correct with no background job.
- **Why bounded queries instead of one unbounded fetch?** Per-invoice VAT rounding can't be pushed into SQL, so we load
  all SENT invoices plus PAID invoices in the 12-month window, each capped at `DASHBOARD_MAX_ROWS = 5000`. Above that the
  page shows "Showing partial data" and the aggregation moves to SQL or a materialized summary table at larger scale.

### Billing & plan limits talking points

- **Why server-side quota inside the creating transaction?** Reading the plan and counter before the transaction, then writing, would let two concurrent requests both pass and exceed the limit. Doing it inside the transaction — after the row-locking `nextInvoiceNumber` increment — serializes concurrent creates for the same org and rolls back cleanly on limit reached, keeping invoice numbers gapless.
- **Why never trust the success URL?** A user could craft `?checkout=success` without paying. The plan is never changed from a redirect; it changes only via signature-verified webhooks (Day 11) using `metadata.orgId`.
- **Why `metadata.orgId` on both the checkout session and the subscription?** The session tells Day 11 which org paid (`client_reference_id`/`metadata`); the subscription metadata carries it forward so `customer.subscription.updated/deleted` webhooks can update the correct org.
- **Why idempotency keys?** Two rapid clicks must not create two Stripe Customers. A key derived from `orgId` makes customer creation idempotent.
- **Why test-mode-only?** Live keys are refused at the helper level so the portfolio can never accidentally hit real Stripe production.

### Invoice PDF talking points

- **Why generate PDFs server-side?** Client-side PDF generation would expose amounts and business logic to the browser, and would require shipping a heavy PDF library to the client bundle. Server-side generation keeps the rendering logic trusted, lets us recompute amounts from the database (never trusting the client), and avoids CORS/font/network issues in the browser.
- **Why do PDF and UI share `formatMoney`/`calcTotals`?** So the PDF and the screen can never disagree. Both compute totals from the same stored items using the same integer-minor-unit math and the same currency formatting.
- **Why do route handlers need their own guard?** Layouts and middleware don't re-run on client-side navigation, and middleware can't access the request body. Every page, server action, and route handler must call `requireOrgAction`/`getSessionUser` itself. Route handlers return `Response` objects (no `NEXT_REDIRECT`), so they handle 401/404/403 directly.

## Billing & plan limits (Day 10)

Day 10 adds Stripe Checkout for the Pro plan (test mode only) plus a Free plan limit of 5 invoices per month, enforced server-side.

### Env vars

| Variable | Description |
|---|---|
| `STRIPE_SECRET_KEY` | Stripe test mode secret key (`sk_test_...`). Live keys (`sk_live_*`) are refused by `src/lib/stripe.ts` — this portfolio project runs in Stripe test mode only. |
| `STRIPE_PRO_PRICE_ID` | Stripe Price id for the Pro plan, created by `npm run stripe:setup` and written to `.env`. Required only when a billing action runs. |

### Scripts

- `npm run stripe:setup` — dev-only. Creates (or reuses by `lookup_key`) the Stripe Product "InvoiceFlow Pro" and a recurring monthly Price (GBP 9.00 / `invoiceflow_pro_monthly`). Writes `STRIPE_PRO_PRICE_ID` to `.env` silently (prints only "price configured: yes"). Refuses non-test keys. Also verifies/creates a Customer Portal configuration in test mode.
- `npm run dev:set-plan -- <orgSlug> <FREE|PRO>` — dev-only. Sets `Organization.plan` directly so you can test limits and the Pro state before webhooks exist (Day 11). Real plan changes come from Stripe webhooks on Day 11.
- `npm run dev:cleanup` — dev-only. Dry-run by default; `npm run dev:cleanup -- --yes` actually deletes test accounts (`^test[0-9a-z._-]*@example\.com$`, case-insensitive). Refuses production and unverified DB hosts.

### Why a counter, not `count(*)`

A new `UsageCounter` table stores `invoicesCreated` per org per UTC month (`period`, e.g. `2026-12`). It's better than `count(*)` on invoices because:
1. **Deleting a draft must not refund quota** — counter rows persist even when invoices are deleted.
2. **Race safety** — quota is consumed inside the same transaction that creates the invoice, right after the per-org `nextInvoiceNumber` increment (which row-locks the Organization row). If the Free limit is reached, a `QuotaExceededError` is thrown inside the transaction, rolling the whole thing back — so the invoice number counter is never burned (numbers stay gapless).

### Test-mode-only guard

`src/lib/stripe.ts` is server-only (`"server-only"`), lazy, and throws a clear error if `STRIPE_SECRET_KEY` is missing or not a `sk_test_` key. No Stripe code ever runs with a live key.

### Price from server env, never the client

The Stripe price id comes from `STRIPE_PRO_PRICE_ID` (server env). No amounts or price ids are ever accepted from the client — forged `priceId`, `orgId`, `plan`, or `customer` fields are ignored.

### Customer race safety

`startCheckoutAction` ensures a Stripe Customer exists once per org using an idempotency key derived from the org id, then a conditional `updateMany({ where: { id, stripeCustomerId: null } })`. Two concurrent clicks leave exactly one `stripeCustomerId` stored and reuse it on the second call.

### Plan changes

No Day 10 action sets `Organization.plan`. Plan changes happen only via Stripe webhooks on Day 11 (signature verified). The success page only shows "Your plan updates in a few seconds once Stripe confirms."

### How I prove isolation (billing cases)

Integration tests (`src/tests/integration/billing.test.ts`, 15 cases) run against the isolated Neon `test` branch with `@/lib/stripe` mocked (Stripe is never called for real):

1. FREE org: 5 invoices succeed, the 6th returns `LIMIT_REACHED` (used 5, limit 5, `resetsOn` correct); no 6th row exists and `nextInvoiceNumber` is not incremented by the failed attempt (rollback keeps numbers gapless).
2. Concurrency: 8 simultaneous creates on a FREE org (0 used) → exactly 5 invoices, exactly 3 `LIMIT_REACHED`, consecutive numbers 1..5, counter row `invoicesCreated = 5`.
3. Deleting a DRAFT does not give quota back (create 5, delete one, 6th still `LIMIT_REACHED`).
4. Month rollover with injectable `now`: at the limit in month X, creating in month X+1 succeeds (new period row); year rollover works (Dec 31 23:59:59 UTC → Jan 1 00:00:00).
5. PRO org: unlimited (create 8+ invoices), counter still increments; switching PRO→FREE via raw `db` re-applies the limit from the current counter.
6. Quota is per org: Org A at the limit does not affect Org B; counters never mix.
7. `canUpgrade` is true for OWNER and false for MEMBER in `LIMIT_REACHED`; MEMBER can still create while under the limit.
8. `startCheckoutAction`: OWNER gets a redirect to the mocked session URL; Stripe mock received `price` from env, `client_reference_id` = guard org id, `metadata.orgId` and `subscription_data.metadata.orgId`, correct success/cancel URLs.
9. MEMBER gets `FORBIDDEN`, non-member `NOT_FOUND`, unauthenticated `UNAUTHENTICATED`; Stripe mock never called.
10. Already PRO returns `ALREADY_PRO` and Stripe is not called.
11. Customer creation is race-safe: two simultaneous calls leave ONE `stripeCustomerId` stored; the idempotency key is passed.
12. `openPortalAction`: OWNER with a customer id gets a redirect; without a customer id gets a friendly error; MEMBER `FORBIDDEN`; Org A cannot open Org B's portal (uses its own customer id only).
13. Stripe failure (mock throws): friendly `STRIPE_ERROR`, no stack trace or key in the result, `plan` unchanged.
14. No action in this day ever changes `Organization.plan`: after checkout start, portal open and every failure path, `plan` is unchanged in the DB.
15. Overview/usage numbers are tenant-scoped and match the counter.

### Interview talking points

- **Why server-side quota inside the creating transaction?** Reading the plan and counter before the transaction, then writing, would let two concurrent requests both pass and exceed the limit. Doing it inside the transaction — after the row-locking `nextInvoiceNumber` increment — serializes concurrent creates for the same org and rolls back cleanly on limit reached, keeping invoice numbers gapless.
- **Why never trust the success URL?** A user could craft `?checkout=success` without paying, or be redirected to another org's URL. The plan is never changed from a redirect; it changes only via signature-verified webhooks (Day 11) using `metadata.orgId`.
- **Why `metadata.orgId` on both the session and the subscription?** The checkout session lets Day 11 know which org paid (via `client_reference_id`/`metadata`); the subscription metadata carries it forward so `customer.subscription.updated/deleted` webhooks can update the correct org even after checkout.
- **Why idempotency keys?** Two rapid clicks must not create two Stripe Customers or two Checkout Sessions. A key derived from `orgId` makes customer creation idempotent.
- **Why test-mode-only?** Live keys are refused at the helper level so the portfolio can never accidentally hit real Stripe production.

## Stripe webhooks (Day 11)

Day 11 keeps `Organization.plan` in sync with Stripe subscriptions using signature-verified webhooks. Test mode only; public invoice page and client-side payment handling are Day 12.

### Flow diagram (ASCII)

```
Stripe (test mode)
     |
     v  HTTPS POST (stripe-signature header)
+---------------+
| /api/webhooks |  GET / other -> 405
|   /stripe     |  body > ~1 MB -> 413
+---------------+
     |
     v  read RAW body (req.text()), never req.json() first
verify signature with constructEvent(raw, signature, STRIPE_WEBHOOK_SECRET)
     |  bad/missing signature -> 400 {error: "INVALID_SIGNATURE"}, nothing processed
     |  STRIPE_WEBHOOK_SECRET missing -> 500 {error: "WEBHOOK_NOT_CONFIGURED"}
     v  livemode == true -> 200 {received: true}, ignored (test mode only)
+--------------------------+
|  StripeEvent insert-first|  idempotency key = Stripe event id (evt_...)
|  (one Prisma transaction)|  P2002 (already seen) -> 200 duplicate, no double-apply
+--------------------------+
     |
     v  handler map by event.type
 checkout.session.completed (mode=subscription, paid)
   -> org = metadata.orgId / client_reference_id, cross-check customer id
   -> plan=PRO, stripeSubscriptionId, stripeCustomerId (if missing), planEventAt
 customer.subscription.created / updated
   -> decideSubscriptionUpdate (status->plan, out-of-order via planEventAt,
      old-subscription id match) -> apply or ignore
 customer.subscription.deleted
   -> downgrade to FREE only for the current subscription; keeps stripeCustomerId
 invoice.payment_failed -> PROCESSED, no plan change (no emails today)
 other -> 200, IGNORED reason "unhandled_type"
     |
     v  Organization.plan updated; StripeEvent row outcome set (PROCESSED/IGNORED)
     |
     v  200 {received: true} (Stripe stops retrying)
     ^  processing throws -> transaction rolls back (no row), 500 (Stripe retries)
```

### Why the raw body

Stripe's signature is computed over the raw request body. Calling `req.json()` first would parse/re-serialize the body and break signature verification, so the route reads `await req.text()` and verifies on that exact string. Missing or bad signature returns `400 {error: "INVALID_SIGNATURE"}` with nothing processed and no details in the body.

### Why insert-first in one transaction

The `StripeEvent` row is created first (insert-first idempotency). A duplicate delivery blocks on the unique `id`, then gets Prisma `P2002` and returns `200 duplicate` — exactly one application even when the same event is delivered 5 times in parallel. The handler runs inside the **same** transaction; if it throws, the whole transaction rolls back (the `StripeEvent` row disappears), the route returns `500`, and Stripe retries. Ignored events return `200` (not retryable) because there is nothing to fix.

### Out-of-order protection

`Organization.planEventAt` stores the `event.created` of the last applied plan-affecting event. An event strictly older than `planEventAt` is ignored as stale (`stale_event`). Equal timestamps are applied. An old subscription's late `deleted` event can never downgrade an org that already has a newer `stripeSubscriptionId` (`wrong_subscription`).

### Cross-org safety

Org identity comes from the verified payload (`metadata.orgId` / `client_reference_id`, falling back to `stripeCustomerId` lookup) and is cross-checked against the DB: the org must exist, and when the org has a `stripeCustomerId` it must equal the event's customer. Mismatches are `IGNORED` (`customer_mismatch`, `no_org_metadata`) with `200` and no changes.

### Status-to-plan table (from `src/lib/stripe-sync.ts`)

| Stripe subscription status | Plan | Notes |
|---|---|---|
| `active`, `trialing`, `past_due` | `PRO` | `past_due` keeps access as a grace period (UI shows a warning) |
| `canceled`, `unpaid`, `incomplete_expired`, `paused` | `FREE` | |
| `incomplete` | (no change) | payment not completed yet |
| unknown | (no change) | |

### No outbound Stripe calls in the handler

The webhook handler (`src/lib/stripe-webhook.ts`) uses the event payload only. It never calls the Stripe API, which keeps it deterministic and fully unit-testable. The only Stripe SDK usage is signature verification in the route (`constructEvent`) and test helpers.

### Test mode only

Live mode is forbidden: `event.livemode === true` is ignored with `200` and logged as one short line; nothing is applied. `src/lib/stripe.ts` refuses any key that isn't `sk_test_`.

### Local setup (Stripe CLI)

1. `stripe login` in your own terminal and approve in the browser.
2. In a SEPARATE terminal: `stripe listen --forward-to localhost:3000/api/webhooks/stripe`. Copy the `whsec_...` it prints into `.env` as `STRIPE_WEBHOOK_SECRET=...` yourself, then restart `npm run dev`.
3. The CLI secret works only locally (`stripe listen` forwards to localhost).

### Production webhook (Vercel)

After the first deploy, in the Stripe Dashboard (**Test mode**) > Developers > Webhooks > Add endpoint `https://<live-url>/api/webhooks/stripe`, select events:
`checkout.session.completed`, `customer.subscription.created`, `customer.subscription.updated`, `customer.subscription.deleted`, `invoice.payment_failed`. Copy that endpoint's signing secret into Vercel as `STRIPE_WEBHOOK_SECRET` (NOT the CLI's `whsec_` — the CLI secret works only locally; the dashboard endpoint secret works only for the live URL). Redeploy. The Vercel DB must be the main Neon branch with all migrations applied (`prisma migrate deploy` against the main `DATABASE_URL`).

### Dev-only webhook sender

`npm run dev:send-webhook -- <fixture> [orgSlug]` builds a signed fake event with `stripe.webhooks.generateTestHeaderString` using `STRIPE_WEBHOOK_SECRET` from `.env` and POSTs it to `http://localhost:3000/api/webhooks/stripe`. Fixtures: `subscription-active`, `subscription-canceled`, `bad-signature`, `duplicate`. Dev-only (refuses production), never prints the secret.

### How I prove isolation (webhook cases)

Integration tests (`src/tests/integration/stripe-webhook.test.ts`, 17 cases) run against the isolated Neon `test` branch with real signed payloads:

1. Valid signed `checkout.session.completed` (subscription, paid) for Org A → plan PRO, `stripeSubscriptionId` and `planEventAt` stored, one `StripeEvent` row PROCESSED; Org B unchanged.
2. Missing signature → 400; wrong signature → 400; payload tampered after signing → 400; nothing written, no stack trace or secret in bodies.
3. Same event id twice → second returns 200 duplicate, exactly one row, plan applied once.
4. Same event 5x in parallel → exactly one application, one row, no unhandled error, all responses 200.
5. `customer.subscription.updated`: active → PRO; `past_due` keeps PRO; `cancel_at_period_end: true` keeps PRO and stores flag + period end; `canceled`/`unpaid`/`incomplete_expired` → FREE; `incomplete` → no change.
6. `customer.subscription.deleted` for the current subscription → FREE, keeps `stripeCustomerId`.
7. Old subscription's late `deleted` (different id) does NOT downgrade.
8. Out-of-order: newer canceled then older active → older ignored as stale, plan stays FREE.
9. Cross-org: Org A's orgId with Org B's customer → IGNORED, both unchanged; unknown orgId → IGNORED 200; no org metadata → IGNORED.
10. `checkout.session.completed` mode payment → marks the referenced invoice PAID via `handleInvoicePaymentCompleted` and stores `stripePaymentIntentId`; `payment_status: unpaid` → IGNORED; `payment_status: unpaid` subscription checkout → not PRO.
11. `livemode: true` → ignored 200, nothing changes.
12. Unknown event type → 200, IGNORED `unhandled_type`.
13. Atomic rollback: forced handler failure → 500, no `StripeEvent` row remains, retry succeeds.
14. `subscription_belongs_to_other_org` → IGNORED, unique constraint respected, no crash.
15. After webhook upgrade `createInvoiceAction` allows a 6th invoice; after downgrade the Free limit re-applies from the current counter (end to end with the real action and mocked auth).
16. GET → 405; body over the size cap → 413.
17. `invoice.payment_failed` → PROCESSED with no plan change.

### Interview talking points

- **Why do plan changes happen only from verified webhooks?** A user could craft `?checkout=success` without paying, or be redirected to another org's URL. The plan is never changed from a redirect or client input; it changes only from a signature-verified Stripe event using `metadata.orgId` (or the dev helper `dev:set-plan`).
- **Why idempotency by event id?** Stripe can deliver the same event more than once (network retries). Inserting a `StripeEvent` row keyed by the event id first makes exactly one application win; duplicates return `200` and never re-apply.
- **Why can Stripe events arrive out of order, and how is that handled?** `customer.subscription.updated/deleted` for the same subscription can be delivered in any order. `planEventAt` (the `event.created` of the last applied plan-affecting event) makes strictly-older events stale and ignored; the current `stripeSubscriptionId` prevents an old subscription's late `deleted` from downgrading an org that already has a newer subscription.
- **Why is `metadata.orgId` cross-checked against the customer id?** A forged or misdirected event could name one org while carrying another org's customer. Requiring `org.stripeCustomerId === event.customer` (when the org has a customer) rejects cross-org events with `200` and no changes.
- **Why return 500 on handler failure but 200 on ignored events?** A handler failure means the work didn't complete, so Stripe should retry (500) and the transaction rolls back so no partial `StripeEvent` row survives. An ignored event is a deliberate, final decision (unknown type, stale, wrong org) so Stripe should not retry (200).
- **Why no outbound Stripe calls in the handler?** Using only the event payload keeps the handler deterministic, fast, and fully unit-testable without the Stripe SDK or network.

## Public invoice page + client payments (Day 12)

Day 12 adds a public (no-login) invoice page at `/invoice/[publicId]` where anyone with the unguessable `publicId` link can view the invoice and pay online via Stripe Checkout (`mode: payment`).

### Flow

1. Seller creates/sends an invoice (status SENT) in the dashboard.
2. The invoice email now includes a public link (`PUBLIC_INVOICE_LINK_ENABLED = true`).
3. Customer clicks the link → lands on `/invoice/[publicId]` (no login required).
4. Customer clicks "Pay now" → `payInvoiceAction` creates a Stripe Checkout session (`mode: payment`, `line_items` with `price_data`, `metadata.invoiceId` + `metadata.orgId`).
5. Customer completes payment on Stripe → Stripe redirects back to `?payment=success`.
6. Stripe sends `checkout.session.completed` (mode: payment) webhook → `handleInvoicePaymentCompleted` marks the invoice PAID, stores `stripePaymentIntentId`, writes a PAID event.
7. The public page polls `/api/invoice/[publicId]/status` and shows "Payment confirmed" when PAID.

### Security

- `publicId` is 64 hex chars (~256-bit entropy), unique across all orgs, validated by format before any DB lookup.
- No auth guard on the public page: the publicId IS the authorization (capability URL).
- The org id always comes from the invoice row, never from the caller.
- Totals are recomputed server-side; the client is never trusted for amounts.
- `stripePaymentIntentId` is set only from the verified webhook, never from client input.
- `/invoice/:path*` gets `noindex, no-referrer, no-store` headers.
- OWNER can rotate the public link (`invoice:rotate-link`) which invalidates the old URL.

### Dev helpers

- `npm run dev:send-webhook -- payment-success <orgSlug> <invoiceId>` — sends a signed `checkout.session.completed` (mode: payment, paid) fixture.
- `npm run dev:seed-invoices <orgSlug> <count> --statuses` — seeds SENT invoices that are payable online.
- `npm run dev:seed-invoices <orgSlug> <count> --spread` — (dev-only) seeds PAID invoices with `paidAt` spread across the last 12 months in GBP and USD, plus SENT pending, SENT overdue and DRAFT invoices. Sets the org to Pro (bypasses the Free limit the documented dev way) so the dashboard chart has data across months.

## Dashboard & metrics (Day 13)

The dashboard Overview page (`/dashboard/[orgSlug]`) shows the org's headline metrics and a revenue chart. It is guarded by `requirePermission(slug, "invoice:read")` (MEMBER and OWNER may see it); the org id comes only from the guard result.

### Metric definitions
- **Revenue** = sum of totals of PAID invoices, bucketed by `paidAt` (UTC calendar month).
- **Pending** = sum of totals of SENT invoices that are NOT overdue (`dueDate >= today`).
- **Overdue** = sum of totals of SENT invoices with `dueDate < today` (computed, never stored), plus a count.
- **DRAFT** invoices count in none of the three.
- Every KPI is computed **per currency** (GBP, USD, EUR). Amounts are never converted between currencies.

### Why totals come from `calcTotals` per invoice
Revenue, Pending and Overdue all recompute each invoice's total with `calcTotals(items, vatBps)` — the exact same function used by the invoice page, the PDF and the webhook. This guarantees the dashboard numbers always equal what users see on invoices and PDFs, including per-invoice VAT rounding (VAT is calculated once on the subtotal, rounded half-up with integer math).

### Money and dates
- All amounts are **integer minor units** (pence/cents) everywhere; floats are never used. Formatting happens only at display time via `formatMoney`.
- Month buckets are **UTC calendar months**. The chart shows the last 12 months including the current one, oldest to newest, with zero-filled months.
- PAID revenue is bucketed by `paidAt` (payment date), never by `createdAt` or `issueDate`.
- OVERDUE is computed from `dueDate < startOfTodayUTC(now)`; a PAID invoice with a past due date is never overdue.

### Currency handling
Each KPI is computed per currency. The page shows one currency at a time via `?cur=GBP|USD|EUR` (whitelisted; anything else falls back to the default). The default is the org's `defaultCurrency` if it has data, else the currency with the most activity, else the org default. When more than one currency has data, currency pills are shown with the hint "Amounts are never converted between currencies".

### KPI cards
- **Revenue** (this month) with a small "vs last month" delta: absolute difference in minor units (formatted) plus percent computed with integer math rounded to 1 decimal; "n/a" when last month is 0 (never divides by zero).
- **Pending**: amount + count of invoices.
- **Overdue**: amount + count, with a red accent only when the count is greater than 0.

### Chart
"Revenue, last 12 months" — a Recharts `BarChart` (PAID revenue in the selected currency, bucketed by `paidAt`) inside a fixed-height card with `min-w-0` so it never overflows. It has an `aria-label` summarizing total and best month plus a visually hidden data table for screen readers. Animations are disabled.

### Bounded queries and scale
All invoice data is loaded through `tenantDb(ctx.org.id)` with explicit `select` (no raw SQL). Two bounded queries are used instead of one unbounded: (a) all SENT invoices, (b) PAID invoices paid in the 12-month window. Each is capped at `DASHBOARD_MAX_ROWS = 5000`; if a cap is hit the page shows a small amber "Showing partial data" note. Because per-invoice VAT rounding cannot be pushed into SQL `groupBy`, aggregation happens in TypeScript over these bounded rows. At larger scale this moves to SQL aggregation or a materialized summary table.

### Empty states and loading
- No invoices at all: friendly EmptyState ("Create your first invoice" / "Add a client first").
- Invoices but no PAID revenue in 12 months: chart area shows "No paid invoices yet".
- Zero Pending/Overdue: shows "0" with neutral text.
- `loading.tsx` renders KPI-card and chart skeletons so there is no layout shift.

### Dev helpers
- `npm run dev:seed-invoices <orgSlug> <count> --spread` — seeds data across 12 months in two currencies so the dashboard chart has something to show.

## Demo mode (Day 14)

### How it works
Demo mode lets anyone spin up a throwaway "demo" organization (`isDemo = true`) with pre-seeded clients and invoices, without needing to register. A demo org is created by `startDemoAction`, which:
- requires `DEMO_ENABLED` to be exactly `"true"` (otherwise `NOT_FOUND`),
- creates a demo user (owner) and a demo org with an `demoExpiresAt` set `DEMO_TTL_HOURS` in the future,
- seeds demo data (8 clients, 30 invoices) into the org's tenant database,
- signs the user in as the org owner and redirects to `/dashboard/[orgSlug]`.

Demo orgs are rate-limited per IP (`dev:purge-demos` / `startDemoAction` rate limit) and capped by `DEMO_MAX_ACTIVE` concurrent demo orgs. Expired demo orgs are removed by `purgeExpiredDemos`.

### Safety rules (enforced server-side, never only in the UI)
Demo orgs are a sandbox: nothing in a demo org reaches a real provider.
- **No real email:** `sendInvoiceAction` and `createInviteAction` skip `sendInvoiceEmail`/`sendInviteEmail` entirely. The invoice still transitions to `SENT` and returns a "Demo mode: no real email is sent" message.
- **No Stripe:** `startCheckoutAction`, `openPortalAction` and the public `payInvoiceAction` all short-circuit in a demo org (`DEMO_DISABLED` / `NOT_PAYABLE`) and never call the Stripe SDK.
- **No plan changes:** demo orgs cannot upgrade to Pro (billing actions are disabled).
- **Data caps:** demo orgs are limited to 100 clients (enforced in `createClientAction`).

Demo data is isolated per org via `tenantDb(orgId)`, and demo-only users are cleaned up by the purge.

### Environment variables
| Variable | Default | Meaning |
|---|---|---|
| `DEMO_ENABLED` | `"false"` | Must be exactly `"true"` to enable demo workspace creation. |
| `DEMO_MAX_ACTIVE` | `"30"` | Max number of concurrently active demo orgs; above this returns `DEMO_BUSY`. |
| `DEMO_TTL_HOURS` | `"24"` | Lifetime of a demo org before it becomes eligible for purge. |

### Purge command
`npm run dev:purge-demos` runs `purgeExpiredDemos(now, limit)`, which deletes only demo orgs whose `demoExpiresAt` is in the past plus demo-only users (demo users who are also members of a non-demo org are kept). It also removes their `StripeEvent` rows. Non-demo orgs are never touched.

## npm scripts

| Script | Description |
|---|---|
| `npm run dev` | Start Next.js dev server |
| `npm run build` | Production build |
| `npm run start` | Start production server |
| `npm run lint` | Run ESLint |
| `npm run typecheck` | TypeScript type check (`tsc --noEmit`) |
| `npm run test` | Run Vitest |
| `npm run test:integration` | Run cross-tenant isolation tests on the Neon `test` branch |
| `npm run db:migrate` | Prisma migrate dev |
| `npm run db:studio` | Open Prisma Studio |
| `npm run db:generate` | Generate Prisma Client |
| `npm run dev:add-member` | Dev-only: create/update a membership in an org |
| `npm run dev:seed-invoices` | Dev-only: seed invoices with line items (and events with `--statuses`) in an org |
| `npm run dev:cleanup` | Dev-only: dry-run or delete (`--yes`) test accounts (`test*@example.com`) |
| `npm run dev:set-plan` | Dev-only: set an org's plan directly (`FREE|PRO`) for pre-webhook testing |
| `npm run dev:send-webhook` | Dev-only: POST a signed fake Stripe webhook fixture to the local route |
| `npm run stripe:setup` | Dev-only: create/find the Stripe Pro product+price and write `STRIPE_PRO_PRICE_ID` to `.env` |

## Roadmap (15 days)

| Day | Feature | Status |
|---|---|---|
| 1 | Project setup, Prisma schema, Neon DB, landing page, health API | Done |
| 2 | Auth.js register/login with Zod validation | Done |
| 3 | Create Organization, /dashboard/[orgSlug] routing, workspace switcher | Done |
| 4 | Multi-tenancy guard `requireOrg(slug)`, team/membership management | Done |
| 5 | Team invite flow (create, token, email via Resend, accept, pending management) | Done |
| 6 | Clients CRUD (list, search, pagination, create, edit, delete) | Done |
| 7 | Invoices + line items + GBP/USD/EUR + VAT | Done |
| 8 | Invoice status lifecycle (DRAFT→SENT→PAID, OVERDUE, email, timeline) | Done |
| 9 | @react-pdf/renderer invoice PDF generation | Done |
| 10 | Stripe subscription checkout (Pro plan, test mode) | Done |
| 11 | Stripe webhooks — keep Organization.plan in sync with verified Stripe subscription events | Done |
| 12 | Public invoice page + client invoice payments (checkout.session.completed mode=payment) | Done |
| 13 | Dashboard Overview (3 KPI cards + 12-month revenue chart, per-currency, tenant-scoped) | Done |
| 14 | Demo mode: isolated demo workspaces, safety rules, purge command | Done |
| 15 | Audit log, activity feed, performance, production hardening, launch | |

## License

MIT
