<div align="center">

<!-- Animated gradient header (capsule-render). Change text/colors freely. -->
<img width="100%" src="https://capsule-render.vercel.app/api?type=waving&height=220&color=0:2563eb,50:7c3aed,100:06b6d4&text=InvoiceFlow&fontSize=64&fontColor=ffffff&fontAlignY=36&animation=fadeIn&desc=Multi-tenant%20B2B%20invoicing%20SaaS&descSize=20&descAlignY=58" alt="InvoiceFlow banner" />

<!-- Animated typing line -->
<a href="https://github.com/the-abrar/invoiceflow">
  <img src="https://readme-typing-svg.demolab.com?font=Fira+Code&weight=600&size=20&pause=1200&color=2563EB&center=true&vCenter=true&width=760&lines=Tenant+isolation+you+can+actually+prove;Money+in+integer+minor+units%2C+never+floats;Idempotent+Stripe+webhooks+%2B+online+invoice+payments;327+unit+tests+%2B+integration+tests+on+a+separate+DB+branch" alt="Typing animation of project highlights" />
</a>

<br/>

[![CI](https://img.shields.io/github/actions/workflow/status/the-abrar/invoiceflow/ci.yml?branch=main&style=for-the-badge&logo=githubactions&logoColor=white&label=CI)](https://github.com/the-abrar/invoiceflow/actions)
[![Live Demo](https://img.shields.io/badge/Live_Demo-Try_it_in_1_click-2563eb?style=for-the-badge&logo=vercel&logoColor=white)](<[LIVE_URL](https://invoiceflow-brown.vercel.app/)>)
[![License: MIT](https://img.shields.io/badge/License-MIT-22c55e?style=for-the-badge)](LICENSE)
[![Node](https://img.shields.io/badge/Node-%E2%89%A5_20-339933?style=for-the-badge&logo=nodedotjs&logoColor=white)](https://nodejs.org)

![Next.js](https://img.shields.io/badge/Next.js_15-000000?style=flat-square&logo=nextdotjs&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?style=flat-square&logo=typescript&logoColor=white)
![Prisma](https://img.shields.io/badge/Prisma_7-2D3748?style=flat-square&logo=prisma&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/Neon_Postgres-4169E1?style=flat-square&logo=postgresql&logoColor=white)
![Auth.js](https://img.shields.io/badge/Auth.js_v5-7c3aed?style=flat-square)
![Stripe](https://img.shields.io/badge/Stripe_(test_mode)-635BFF?style=flat-square&logo=stripe&logoColor=white)
![Tailwind](https://img.shields.io/badge/Tailwind_CSS-06B6D4?style=flat-square&logo=tailwindcss&logoColor=white)
![Vitest](https://img.shields.io/badge/Vitest-6E9F18?style=flat-square&logo=vitest&logoColor=white)
![Playwright](https://img.shields.io/badge/Playwright-2EAD33?style=flat-square&logo=playwright&logoColor=white)

### [Try the live demo](<LIVE_URL>) &nbsp;·&nbsp; [Watch the 2-min video](<VIDEO_URL>) &nbsp;·&nbsp; [Architecture](#-architecture) &nbsp;·&nbsp; [How I prove isolation](#-how-i-prove-tenant-isolation)

> **One click, no signup.** The demo creates a private throwaway workspace with fake data (auto-expires after 24 h). No real email is sent and no real payment is possible in demo workspaces.

</div>

---

## Contents

- [What it does](#-what-it-does)
- [Screenshots](#-screenshots)
- [Why it is interesting](#-why-it-is-interesting)
- [Tech stack](#-tech-stack)
- [Architecture](#-architecture)
- [How I prove tenant isolation](#-how-i-prove-tenant-isolation)
- [Key engineering decisions](#-key-engineering-decisions)
- [Test strategy](#-test-strategy)
- [Security notes](#-security-notes)
- [Limitations and what I would do next](#-limitations-and-what-i-would-do-next)
- [Getting started locally](#-getting-started-locally)
- [Scripts](#-scripts)
- [Project structure](#-project-structure)
- [Roadmap](#-roadmap-15-days)

---

## ✨ What it does

Companies (tenants) invoice their clients, send the invoice, and get paid online.

| | Feature |
|---|---|
| 🏢 | **Workspaces and roles**: create organizations, switch between them, `OWNER` / `MEMBER` roles enforced on the server |
| ✉️ | **Team invitations**: single-use, expiring links; only a SHA-256 hash of the token is stored |
| 👥 | **Clients**: create, edit, search, sort, paginate; clients with invoices cannot be deleted |
| 🧾 | **Invoices**: line items, **GBP / USD / EUR**, VAT, per-organization sequential numbers |
| 🔄 | **Lifecycle**: `DRAFT → SENT → PAID`, `OVERDUE` computed, full activity timeline |
| 📧 | **Send by email** (Resend) with a safe fallback when delivery fails |
| 📄 | **PDF export** (React-PDF, bundled fonts, multi-page safe) |
| 🔗 | **Public invoice page** (unguessable link, no login) with **Pay now** via Stripe Checkout |
| 💳 | **Pro subscription** (Stripe Checkout + customer portal) and a **Free plan limit** of 5 invoices / month |
| 🪝 | **Stripe webhooks**: signature-verified, idempotent, out-of-order safe |
| 📊 | **Dashboard**: Revenue / Pending / Overdue KPIs per currency and a 12-month revenue chart |
| 🎯 | **One-click demo workspace** with realistic fake data, safe by construction |

---

## 🖼 Screenshots

> Captured from the demo workspace (fake data only). Run `npm run docs:screenshots` to regenerate.

<div align="center">

| Overview | Invoices |
|:---:|:---:|
| <img src="docs/screenshots/overview.webp" alt="Overview with KPI cards and 12-month revenue chart" width="420" /> | <img src="docs/screenshots/invoices.webp" alt="Invoices list with status tabs" width="420" /> |

| Invoice detail and timeline | Public pay page |
|:---:|:---:|
| <img src="docs/screenshots/invoice-detail.webp" alt="Invoice detail with activity timeline" width="420" /> | <img src="docs/screenshots/public-invoice.webp" alt="Public invoice page with Pay now button" width="420" /> |

<img src="docs/screenshots/demo.gif" alt="Animated walkthrough: demo start, create invoice, pay with test card, invoice flips to PAID" width="860" />

</div>

---

## 🎯 Why it is interesting

- **Multi-tenant isolation is proven, not claimed.** Guards on every page, action and route handler, plus a tenant-scoped data client, plus integration tests that attack the boundary.
- **Money correctness.** Integer minor units, a documented VAT rounding rule, strict string parsing, DB `CHECK` constraints.
- **Payments done properly.** Raw-body signature verification, event-id idempotency, out-of-order protection, and an amount/currency cross-check before an invoice is marked paid.
- **Concurrency is tested.** Parallel invoice creation, parallel accepts, parallel webhook deliveries.

---

## 🧰 Tech stack

| Layer | Choice | Why |
|---|---|---|
| Framework | **Next.js 15** (App Router), TypeScript | Server Components + Server Actions, one deployable |
| Data | **Prisma 7** + **Neon Postgres** | Typed queries, serverless Postgres, DB branches for tests |
| Auth | **Auth.js v5** (Credentials, JWT) | Edge-safe config split, bcrypt cost 12 |
| Validation | **Zod** | Same schemas on client and server |
| Payments | **Stripe** (test mode) | Checkout, portal, webhooks |
| Email | **Resend** | Invites and invoice emails |
| PDF | **@react-pdf/renderer** | Server-side, same totals as the screen |
| Charts | **Recharts** | Accessible revenue chart |
| UI | **Tailwind CSS** | Consistent, responsive |
| Tests | **Vitest**, **Playwright** (+ axe) | Unit, integration, layout and accessibility |
| Hosting | **Vercel** + **Neon** | Free tier, GitHub deploys |

No separate NestJS backend on purpose: Server Actions and route handlers are enough, and the guard layer is shared in one place.

---

## 🏗 Architecture

```mermaid
flowchart LR
  B[Browser] --> M[Middleware<br/>edge-safe auth only]
  M --> N[Next.js App Router<br/>pages · server actions · route handlers]
  N --> G{{"Guard<br/>requireOrg / requirePermission /<br/>requireOrgAction"}}
  G --> T["tenantDb(orgId)<br/>auto-scoped Prisma"]
  T --> P[(Neon Postgres)]
  N --> S[Stripe<br/>Checkout · Portal]
  N --> R[Resend<br/>email]
  N --> PDF[React-PDF]
  S -- signed webhooks --> W["/api/webhooks/stripe"]
  W --> P
```

**Payment flow (client pays an invoice):**

```mermaid
sequenceDiagram
  autonumber
  participant C as Client (no login)
  participant Pub as /invoice/[publicId]
  participant St as Stripe Checkout
  participant WH as Webhook handler
  participant DB as Postgres
  C->>Pub: open unguessable link
  Pub->>Pub: recompute total with calcTotals
  C->>St: Pay now (amount from server, never the client)
  St-->>C: redirect back to the invoice page
  St->>WH: checkout.session.completed (signed)
  WH->>WH: verify signature on RAW body
  WH->>DB: insert StripeEvent (idempotency) in one transaction
  WH->>WH: check amount + currency match stored invoice
  WH->>DB: markInvoicePaid (idempotent) + PAID event
  Pub-->>C: page refreshes to PAID
```

<details>
<summary><b>ASCII version</b></summary>

```
Browser
  |
  v
Middleware (edge-safe: only "signed in or not")
  |
  v
Next.js App Router -- pages / server actions / route handlers
  |
  v
Guard: requireOrg(slug) / requirePermission / requireOrgAction
  |
  v
tenantDb(orgId)  --> Postgres (Neon)

Side services: Stripe (Checkout, portal, webhooks) · Resend · React-PDF
```
</details>

---

## 🛡 How I prove tenant isolation

Four layers, each tested:

1. **Middleware**: unauthenticated users never reach `/dashboard/*`.
2. **Guard on every page, action and route handler** (layouts do not re-run on client navigation, so the layout alone is never trusted). Non-member → `404` (org existence never revealed), low role → `403`, logged out → `/login`.
3. **`tenantDb(orgId)`**: tenant tables are auto-scoped on every read and write; a conflicting `orgId` throws; `InvoiceItem` is scoped through its invoice.
4. **Database constraints**: unique-per-org invoice numbers, `CHECK` constraints on money and currency, cascading deletes per org.

| Guarantee | Where it is tested |
|---|---|
| Non-member gets `not_member`; low role gets `forbidden`; denied results carry no org data | `src/tests/integration/isolation.test.ts` |
| Cross-tenant `update` / `delete` through `tenantDb` affect nothing; forged `orgId` throws | `isolation.test.ts` |
| Forged `orgId`, `clientId`, `to`, `total`, `status` in form data are ignored | `clients.test.ts`, `invoices.test.ts`, `invoice-lifecycle.test.ts` |
| Invites: hashed token, single-use, race-safe accept, wrong account rejected | `invites.test.ts` |
| Free-plan quota: 8 parallel creates → exactly 5 succeed, numbers stay gapless | `billing.test.ts` |
| Invoice lifecycle: conditional updates, two parallel sends → one transition | `invoice-lifecycle.test.ts` |
| PDF route: 401 / 404 / 403 policy, no data leaks, rate limit | `invoice-pdf.test.ts` |
| Webhooks: bad signature rejected, duplicates applied once, cross-org events ignored | `stripe-webhook.test.ts` |
| Public invoice: DRAFT / missing / malformed links all return the same 404; no internal ids exposed | `public-invoice.test.ts` |
| Dashboard numbers never include another org's rows | `dashboard.test.ts` |
| Demo workspaces are isolated; purge can never touch non-demo data | `demo.test.ts` |

---

## 🧠 Key engineering decisions

<details>
<summary><b>Money: integer minor units, one VAT rounding rule</b></summary>

All amounts are integers (pence / cents). VAT is calculated **once on the invoice subtotal** and rounded half-up with integer math:

```
vat = floor((subtotal * vatBps + 5000) / 10000)
```

Example: subtotal `999` at 20% (`2000` bps) → `199.8` → VAT `200`. User input is parsed from strings without floating point. The dashboard, the invoice page, the PDF and the webhook all use the same `calcTotals`, so they can never disagree.
</details>

<details>
<summary><b>Invoice numbers: a per-org counter, not <code>max()+1</code></b></summary>

`Organization.nextInvoiceNumber` is incremented inside the same transaction that creates the invoice. The row lock serializes concurrent creates, and a rollback does not burn a number.
</details>

<details>
<summary><b>Free-plan quota inside the creating transaction</b></summary>

A `UsageCounter` per org per UTC month is consumed in the same transaction as the invoice. Deleting a draft does not refund quota, and parallel requests cannot exceed the limit.
</details>

<details>
<summary><b>State transitions: conditional updates, not locks</b></summary>

`updateMany({ where: { id, status: expected } })`. If another request already changed the status, the count is `0` and the user sees a friendly "just updated" message. `OVERDUE` is computed (`SENT` and past due), never stored.
</details>

<details>
<summary><b>Webhooks: verified, idempotent, out-of-order safe</b></summary>

- Signature verified on the **raw body** before anything is read.
- A `StripeEvent` row keyed by the Stripe event id is inserted **first**, in the same transaction as the handler. Duplicates hit the unique key and return `200`.
- A handler failure rolls everything back and returns `500` so Stripe retries; deliberate ignores return `200`.
- `planEventAt` and the subscription id stop stale or old-subscription events from changing the plan.
- Before marking an invoice paid, the paid **amount and currency are checked** against the server-recomputed total.
- The plan changes **only** from verified webhook events, never from a success URL.
</details>

<details>
<summary><b>Public invoice link is a capability URL</b></summary>

`publicId` is 64 hex characters, validated before any lookup. DRAFT, missing and malformed ids give an identical 404. The public read uses an explicit minimal `select` and a whitelisted view object (no internal ids, no client email). Headers: `noindex`, `no-referrer`, `no-store`. Owners can rotate the link.
</details>

<details>
<summary><b>The recipient is never taken from the client</b></summary>

Invoice emails go to the stored client email, loaded on the server. Otherwise the app would be a spam relay.
</details>

---

## 🧪 Test strategy

| Suite | What it covers | Command |
|---|---|---|
| **Unit** (327 tests) | Money, validators, status machine, PDF model, dashboard stats, webhook sync logic, demo data | `npm test` |
| **Integration** | Real Postgres on an **isolated Neon `test` branch**: isolation, concurrency, webhooks, quota | `npm run test:integration` |
| **Layout + a11y** | Playwright at 375 / 768 / 950 / 1280 / 1564 / 1920 px, no horizontal overflow, axe checks | `npm run test:layout` |
| **CI** | lint, typecheck, unit tests, build, production smoke test, integration job | GitHub Actions |

Integration tests refuse to run if the test database URL equals the main one, and they delete only rows they created.

---

## 🔐 Security notes

- Generic login error (no user enumeration), bcrypt cost 12, timing-safe compare, safe `callbackUrl` (no open redirect)
- In-memory rate limiting on login, register, PDF, public page and demo start
- Security headers (`X-Frame-Options`, `nosniff`, `Referrer-Policy`, `Permissions-Policy`)
- Stripe **live keys are refused** by the Stripe helper; the project is test mode only
- Secrets only in env vars; `.env*` is git-ignored; `.env.example` lists every variable
- Demo safety enforced **server-side**: no real email, no Stripe calls, size caps, rate limit, auto-expiry

---

## ⚠️ Limitations and what I would do next

I would rather be upfront about these:

- **Payments go to the platform Stripe account (test mode).** A real product would use **Stripe Connect** so money goes to each tenant.
- **In-memory rate limiter**: fine for one instance; production would use Redis / Upstash.
- **No email verification, password reset or MFA** (out of scope for the MVP).
- **No refunds** and no handling of double payments beyond logging.
- **Dashboard aggregation is done in app code** over bounded queries (per-invoice VAT rounding cannot be expressed in SQL `groupBy`). At scale: SQL aggregation or a summary table.
- **Defense in depth**: I would add Postgres **Row-Level Security** on top of `tenantDb`.
- **Resend free tier**: with the default sender, mail only reaches the account owner's address until a domain is verified.

---

## 🚀 Getting started locally

**Prerequisites:** Node 20+, npm, Git, a free [Neon](https://neon.tech) project. Stripe, Resend and the Stripe CLI are optional (features degrade gracefully).

```powershell
git clone https://github.com/the-abrar/invoiceflow.git
cd invoiceflow
npm ci
Copy-Item .env.example .env   # then fill in the values (never commit .env)
npm run db:migrate
npm run dev
```

Open <http://localhost:3000>. Set `DEMO_ENABLED=true` to get the **Try the demo** button.

<details>
<summary><b>Environment variables</b> (names and purpose only)</summary>

| Variable | Purpose |
|---|---|
| `DATABASE_URL` | Neon **pooled** URL (app runtime) |
| `DIRECT_URL` | Neon **direct** URL (migrations) |
| `AUTH_SECRET` | Auth.js secret (`npx auth secret`) |
| `AUTH_URL` | Base URL used in auth, invite and invoice links (set to the live URL on Vercel) |
| `AUTH_TRUST_HOST` | `true` on Vercel |
| `RESEND_API_KEY`, `EMAIL_FROM` | Email delivery (empty key = skipped in dev) |
| `STRIPE_SECRET_KEY` | `sk_test_...` only |
| `STRIPE_PRO_PRICE_ID` | Written by `npm run stripe:setup` |
| `STRIPE_WEBHOOK_SECRET` | CLI secret locally, **dashboard endpoint secret** in production |
| `DEMO_ENABLED`, `DEMO_MAX_ACTIVE`, `DEMO_TTL_HOURS` | Demo workspace controls |
| `TEST_DATABASE_URL`, `TEST_DIRECT_URL` | Isolated Neon test branch (tests and CI only; never on Vercel) |

</details>

<details>
<summary><b>Stripe webhooks locally</b></summary>

```powershell
stripe login
stripe listen --forward-to localhost:3000/api/webhooks/stripe
```

Copy the printed `whsec_...` into `.env` as `STRIPE_WEBHOOK_SECRET`, restart `npm run dev`. Pay with test card `4242 4242 4242 4242`.
</details>

<details>
<summary><b>Deploy to Vercel</b></summary>

1. Import the repo under your personal Vercel account (Next.js preset).
2. Add the env vars above (no `TEST_*`). After the first deploy set `AUTH_URL` to the live URL and redeploy.
3. Run `prisma migrate deploy` against the **main** Neon branch.
4. In the Stripe dashboard (test mode) add an endpoint `https://<live-url>/api/webhooks/stripe` with events `checkout.session.completed`, `customer.subscription.created`, `customer.subscription.updated`, `customer.subscription.deleted`, `invoice.payment_failed`, and use **that endpoint's** signing secret as `STRIPE_WEBHOOK_SECRET`.
</details>

---

## 📜 Scripts

| Script | Description |
|---|---|
| `npm run dev` / `build` / `start` | Develop, build, serve |
| `npm run lint` / `typecheck` | ESLint, `tsc --noEmit` |
| `npm test` | Unit tests |
| `npm run test:integration` | Integration tests on the Neon test branch |
| `npm run test:layout` | Playwright layout + axe checks (dev only) |
| `npm run db:migrate` / `db:studio` / `db:generate` | Prisma helpers |
| `npm run dev:seed-invoices -- <slug> <n> [--statuses] [--spread]` | Seed fake invoices (dev only) |
| `npm run dev:set-plan -- <slug> <FREE\|PRO>` | Set a plan locally (dev only) |
| `npm run dev:send-webhook -- <fixture>` | Send a signed fake Stripe event (dev only) |
| `npm run dev:purge-demos` | Dry-run purge of expired demo workspaces (`--yes` to delete) |
| `npm run dev:cleanup` | Dry-run cleanup of `test*@example.com` data (`--yes` to delete) |
| `npm run stripe:setup` | Create the Pro product and price in Stripe test mode |

All `dev:*` scripts refuse to run against production.

---

## 🗂 Project structure

```
src/
├─ app/
│  ├─ (auth)/                 login, register, server actions
│  ├─ dashboard/[orgSlug]/    overview, invoices, clients, team, billing, settings
│  ├─ invoice/[publicId]/     public invoice page, pay action, public PDF
│  ├─ invite/[token]/         invitation acceptance
│  ├─ demo/                   one-click demo workspace
│  └─ api/                    health, auth, webhooks/stripe
├─ lib/
│  ├─ tenant.ts               guards (requireOrg, requirePermission, requireOrgAction)
│  ├─ tenant-db.ts            tenant-scoped Prisma client
│  ├─ permissions.ts          roles and permission map
│  ├─ money.ts                integer money, VAT, parsing, formatting
│  ├─ invoice-status.ts       transitions, markInvoicePaid (idempotent)
│  ├─ plan-limits.ts          Free-plan quota
│  ├─ stripe-sync.ts          pure webhook decision logic
│  ├─ stripe-webhook.ts       idempotent event processor
│  ├─ dashboard-stats.ts      pure KPI and chart aggregation
│  └─ pdf/                    React-PDF document
├─ components/                shared UI
└─ tests/                     unit + integration
prisma/                       schema + migrations
scripts/                      dev-only helpers
docs/                         screenshots, demo script, known issues
```

---

## 🗓 Roadmap (15 days)

| Day | Milestone | |
|---|---|---|
| 1 | Setup, Prisma schema, Neon, health check | ✅ |
| 2 | Auth (register, login, logout) with Zod | ✅ |
| 3 | Organizations, routing, workspace switcher | ✅ |
| 4 | `requireOrg` guard, RBAC, `tenantDb`, isolation tests | ✅ |
| 5 | Invitations (hashed tokens, Resend, accept flow) | ✅ |
| 6 | Clients CRUD | ✅ |
| 7 | Invoices, line items, GBP/USD/EUR, VAT | ✅ |
| 8 | Status lifecycle, email, timeline | ✅ |
| 9 | PDF invoices | ✅ |
| 10 | Stripe subscription, Free-plan limit | ✅ |
| 11 | Stripe webhooks | ✅ |
| 12 | Public invoice page and online payments | ✅ |
| 13 | Dashboard KPIs and revenue chart | ✅ |
| 14 | Polish, accessibility, demo workspace | ✅ |
| 15 | Docs, screenshots, release | ✅ |

---

<div align="center">

## ⭐ Star history

<a href="https://www.star-history.com/?repos=the-abrar%2Finvoiceflow&type=date&legend=top-left">
 <picture>
   <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/chart?repos=the-abrar/invoiceflow&type=date&theme=dark&legend=top-left" />
   <source media="(prefers-color-scheme: light)" srcset="https://api.star-history.com/chart?repos=the-abrar/invoiceflow&type=date&legend=top-left" />
   <img alt="Star History Chart" src="https://api.star-history.com/chart?repos=the-abrar/invoiceflow&type=date&legend=top-left" />
 </picture>
</a>

<br/>

**Built by [the-abrar](https://github.com/the-abrar)** · MIT licensed · If this helped or impressed you, a ⭐ means a lot.

<img width="100%" src="https://capsule-render.vercel.app/api?type=waving&height=120&color=0:06b6d4,50:7c3aed,100:2563eb&section=footer" alt="footer wave" />

</div>
