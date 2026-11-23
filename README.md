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

Every `/dashboard/[orgSlug]/**` page load verifies membership using `userId + slug`. Non-members get `404` (not `403`, so org existence is not revealed). The layout loads `getOrgMembership(userId, slug)` and calls `notFound()` if it returns `null`.

### Last-used-org cookie

- Name: `last_org`, httpOnly, SameSite=Lax, secure in production, path `/`, 30 days
- Stores only the slug; never trusted — always re-verified against Membership before use
- `/dashboard` redirects to the last-used org if the user is a member, otherwise to the first org

Full `requireOrg(slug, minRole)` with RBAC (OWNER/MEMBER) and cross-tenant isolation tests come on Day 4.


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
| `npm run db:migrate` | Prisma migrate dev |
| `npm run db:studio` | Open Prisma Studio |
| `npm run db:generate` | Generate Prisma Client |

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
