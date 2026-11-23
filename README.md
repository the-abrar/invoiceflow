# invoiceflow

Multi-tenant B2B Invoice SaaS — Day 1 of a 15-day build.

## Stack

- Next.js 15 (App Router) + TypeScript + Tailwind CSS
- Prisma + PostgreSQL (Neon free tier)
- Auth.js (next-auth@beta) — Done
- Stripe (test mode) — Day 5
- Resend — Day 6
- Zod — Day 2
- Recharts — Day 7
- @react-pdf/renderer — Day 8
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
| `org:update`, `org:delete`, `team:invite`, `team:remove`, `team:change-role`, `billing:manage` | OWNER |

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

### Running tests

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
| `AUTH_URL` | `http://localhost:3000` |
| `STRIPE_SECRET_KEY` | Stripe test mode secret key (Day 5) |
| `STRIPE_WEBHOOK_SECRET` | Stripe webhook secret (Day 5) |
| `RESEND_API_KEY` | Resend API key (Day 6) |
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

Open http://localhost:5555 and confirm all 7 tables exist: `User`, `Organization`, `Membership`, `Invitation`, `Client`, `Invoice`, `InvoiceItem`.

## Design decisions

- **Money stored as integer minor units** (pence/cents), never floats — avoids rounding errors.
- **Invoice number unique per org** via `@@unique([orgId, number])`.
- **`publicId` separate from internal `id`** — internal IDs are never exposed in public links.
- **Stripe IDs unique** (`@unique`) so webhook retries can't double-process.
- **`OVERDUE` is computable** (`status = SENT && dueDate < now()`) rather than stored.
- **Prisma 7.10.1** with driver adapter (`@prisma/adapter-pg`) for serverless/Vercel compatibility. Schema URL moved to `prisma/prisma.config.ts` per Prisma 7.10+ requirements.
- **Prisma singleton** cached on `globalThis` only in non-production to prevent multiple clients during hot reload.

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

## Roadmap (15 days)

| Day | Feature | Status |
|---|---|---|
| 1 | Project setup, Prisma schema, Neon DB, landing page, health API | Done |
| 2 | Auth.js register/login with Zod validation | Done |
| 3 | Create Organization, /dashboard/[orgSlug] routing, workspace switcher | Done |
| 4 | Multi-tenancy guard `requireOrg(slug)`, team/membership management | |
| 5 | Stripe checkout, customer portal, webhooks | |
| 6 | Resend email (invoices, receipts) | |
| 7 | Invoice + client CRUD, public invoice view | |
| 8 | @react-pdf/renderer invoice PDF generation | |
| 9 | Invoice status transitions (SENT → PAID → OVERDUE) | |
| 10 | Invoice emailing via Resend | |
| 11 | Organization settings, billing portal | |
| 12 | Advanced filtering, search, pagination | |
| 13 | Audit log, activity feed | |
| 14 | Performance optimization, caching | |
| 15 | Production hardening, monitoring, launch | |

## License

MIT
