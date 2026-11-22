# invoiceflow

Multi-tenant B2B Invoice SaaS — Day 1 of a 15-day build.

## Stack

- Next.js 15 (App Router) + TypeScript + Tailwind CSS
- Prisma + PostgreSQL (Neon free tier)
- Auth.js (next-auth@beta) — Day 2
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
| 2 | Auth.js register/login with Zod validation | |
| 3 | Invoice + client CRUD, public invoice view | |
| 4 | Multi-tenancy guard `requireOrg(slug)`, team/membership management | |
| 5 | Stripe checkout, customer portal, webhooks | |
| 6 | Resend email (invoices, receipts) | |
| 7 | Recharts dashboard analytics | |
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
