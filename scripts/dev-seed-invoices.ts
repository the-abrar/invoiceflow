// scripts/dev-seed-invoices.ts
// Dev-only helper: creates fake invoices with line items (and matching
// invoice events) in an organization so you can test invoices list, view,
// edit, delete and the status lifecycle locally.
//
// Usage:
//   npx tsx scripts/dev-seed-invoices.ts <orgSlug> <count>
//   npx tsx scripts/dev-seed-invoices.ts <orgSlug> <count> --statuses
//
// With --statuses, invoices are created with a mix of DRAFT / SENT / PAID
// statuses and matching events (CREATED, SENT, PAID) so the timeline and the
// status tabs show data. Some SENT invoices get a past due date so the
// computed OVERDUE tab has something to show.
//
// Safety:
//   - Refuses to run when NODE_ENV === "production".
//   - Refuses to run against a DATABASE_URL host we cannot verify as dev
//     (only localhost/127.0.0.1 and *.neon.tech are allowed).
//   - Prints only what it did; never prints secrets or connection strings.

import { db } from "@/lib/db";
import { startOfTodayUTC, addDays } from "@/lib/money";

const LOCAL_HOSTS = ["localhost", "127.0.0.1", "0.0.0.0"];
const ALLOWED_HOST_SUFFIXES = [".neon.tech"];
const STATUSES = ["DRAFT", "SENT", "PAID"] as const;

function fail(message: string): never {
  console.error(`dev-seed-invoices: ${message}`);
  process.exit(1);
}

async function main(): Promise<void> {
  if (process.env.NODE_ENV === "production") {
    fail("refusing to run in production (NODE_ENV=production)");
  }

  const args = process.argv.slice(2);
  const orgSlug = args[0];
  const countArg = args[1];
  const withStatuses = args.includes("--statuses");
  const setPro = args.includes("--pro");
  const spread = args.includes("--spread");
  if (!orgSlug || !countArg) {
    fail('Usage: npx tsx scripts/dev-seed-invoices.ts <orgSlug> <count> [--statuses] [--pro] [--spread]');
  }
  const count = Number.parseInt(countArg, 10);
  if (!Number.isFinite(count) || count < 1 || count > 1000) {
    fail("count must be an integer between 1 and 1000");
  }

  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    fail("DATABASE_URL is not set");
  }

  let host: string;
  try {
    host = new URL(databaseUrl).hostname;
  } catch {
    fail("DATABASE_URL is not a valid URL");
  }

  const isLocal = LOCAL_HOSTS.includes(host);
  const isNeon = ALLOWED_HOST_SUFFIXES.some((suffix) => host.endsWith(suffix));
  if (!isLocal && !isNeon) {
    fail(`refusing to run against unverified database host: ${host}`);
  }

  const org = await db.organization.findUnique({
    where: { slug: orgSlug },
    select: { id: true, name: true, slug: true },
  });
  if (!org) {
    fail(`no organization found with slug ${orgSlug}`);
  }

  // --pro puts the org on the Pro plan so seeding is not capped by the Free
  // limit. Seeding bypasses createInvoiceAction (raw db), so this is explicit.
  // --spread also bypasses the Free limit (it seeds across many months).
  if (setPro || spread) {
    await db.organization.update({
      where: { id: org.id },
      data: { plan: "PRO" },
    });
  }

  const client = await db.client.findFirst({
    where: { orgId: org.id },
    select: { id: true },
  });
  if (!client) {
    fail(`no client found in org "${org.slug}" — run dev:seed-clients first`);
  }

  const descriptions = ["Consulting", "Software license", "Hosting", "Design", "Training"];
  const today = startOfTodayUTC();
  const created: string[] = [];
  let number = 1;
  const existingMax = await db.invoice.findFirst({
    where: { orgId: org.id },
    select: { number: true },
    orderBy: { number: "desc" },
  });
  if (existingMax) number = existingMax.number + 1;

  const statusCounts: Record<string, number> = { DRAFT: 0, SENT: 0, PAID: 0 };

  for (let i = 1; i <= count; i++) {
    // The last invoice is a stress test: 30+ items, long descriptions,
    // special characters (accents, currency symbols) to verify multi-page PDFs.
    const isStressTest = i === count;
    const itemCount = isStressTest ? 35 : 1 + (i % 3);
    const items: { description: string; quantity: number; unitAmount: number; position: number }[] = [];
    for (let j = 0; j < itemCount; j++) {
      const description = isStressTest
        ? `Long description for line ${j + 1}: Café Müller consulting services with £ and € amounts and extra padding text to make the line wrap`
        : descriptions[j % descriptions.length];
      items.push({
        description,
        quantity: isStressTest ? 1 + (j % 3) : 1 + (j % 5),
        unitAmount: isStressTest ? 1500 + j * 100 : 1000 + j * 250,
        position: j,
      });
    }

    let status: "DRAFT" | "SENT" | "PAID";
    let currency = "GBP";
    let issued: Date;
    let due: Date | null;
    let paidAt: Date | null = null;
    let paymentNote: string | null = null;
    let sentAt: Date | null = null;

    if (spread) {
      // PAID invoices with paidAt spread across the last 12 UTC months,
      // alternating GBP/USD so the dashboard shows at least two currencies.
      currency = i % 2 === 0 ? "GBP" : "USD";
      status = "PAID";
      const year = today.getUTCFullYear();
      const month = today.getUTCMonth();
      // Invoice i lands in month offset (11 - (i % 12)) months ago, mid-month.
      const offset = 11 - ((i - 1) % 12);
      issued = addDays(new Date(Date.UTC(year, month - offset, 1)), 0);
      paidAt = addDays(new Date(Date.UTC(year, month - offset, 15)), 0);
      due = addDays(today, 14);
      sentAt = addDays(paidAt, -3);
      paymentNote = "Manual payment ref " + (number + i - 1);
    } else {
      status = withStatuses ? STATUSES[(i - 1) % STATUSES.length] : "DRAFT";
      issued = addDays(today, -(i % 40));
      due = withStatuses && status === "SENT" && i % 3 === 0 ? addDays(today, -5) : addDays(today, 14 + (i % 30));
      if (status === "SENT" || status === "PAID") {
        sentAt = addDays(issued, 1);
      }
      if (status === "PAID") {
        paidAt = addDays(issued, 5);
        paymentNote = "Bank transfer ref " + (number + i - 1);
      }
    }

    const invoice = await db.$transaction(async (tx) => {
      const created = await tx.invoice.create({
        data: {
          orgId: org.id,
          clientId: client.id,
          number: number + i - 1,
          status,
          currency,
          vatBps: 2000,
          issueDate: issued,
          dueDate: due,
          notes: `Fake invoice ${number + i - 1} created by dev-seed-invoices`,
          sentAt,
          paidAt,
          paymentNote,
          emailCount: status === "SENT" || status === "PAID" ? 1 : 0,
          lastEmailedAt: status === "SENT" || status === "PAID" ? sentAt : null,
          items: { create: items },
        },
      });
      await tx.invoiceEvent.create({
        data: {
          orgId: org.id,
          invoiceId: created.id,
          type: "CREATED",
          actorUserId: null,
          meta: {},
        },
      });
      if (sentAt) {
        await tx.invoiceEvent.create({
          data: {
            orgId: org.id,
            invoiceId: created.id,
            type: "SENT",
            actorUserId: null,
            meta: {},
          },
        });
      }
      if (paidAt) {
        await tx.invoiceEvent.create({
          data: {
            orgId: org.id,
            invoiceId: created.id,
            type: "PAID",
            actorUserId: null,
            meta: { source: "manual", paidAt: paidAt.toISOString() },
          },
        });
      }
      return created;
    });
    created.push(invoice.id);
    statusCounts[status] = (statusCounts[status] ?? 0) + 1;
  }

  if (spread) {
    // A few SENT not-yet-due, a few SENT overdue and a few DRAFT invoices so
    // the dashboard shows all three KPI states across both currencies.
    const extra: Array<{ status: "DRAFT" | "SENT"; currency: "GBP" | "USD"; dueOffset: number }> = [
      { status: "SENT", currency: "GBP", dueOffset: 30 },
      { status: "SENT", currency: "USD", dueOffset: 30 },
      { status: "SENT", currency: "GBP", dueOffset: -5 },
      { status: "SENT", currency: "USD", dueOffset: -5 },
      { status: "DRAFT", currency: "GBP", dueOffset: 0 },
      { status: "DRAFT", currency: "USD", dueOffset: 0 },
    ];
    for (const e of extra) {
      const items = [{ description: "Consulting", quantity: 1, unitAmount: 1000, position: 0 }];
      const due = e.status === "DRAFT" ? addDays(today, 14) : addDays(today, e.dueOffset);
      const createdExtra = await db.invoice.create({
        data: {
          orgId: org.id,
          clientId: client.id,
          number: number + created.length,
          status: e.status,
          currency: e.currency,
          vatBps: 2000,
          issueDate: today,
          dueDate: due,
          notes: "Fake invoice created by dev-seed-invoices --spread",
          sentAt: e.status === "SENT" ? addDays(today, -1) : null,
          paidAt: null,
          paymentNote: null,
          emailCount: e.status === "SENT" ? 1 : 0,
          lastEmailedAt: e.status === "SENT" ? addDays(today, -1) : null,
          items: { create: items },
        },
      });
      created.push(createdExtra.id);
      statusCounts[e.status] = (statusCounts[e.status] ?? 0) + 1;
    }
  }

  // Keep the counters consistent with the seeded data so createInvoiceAction
  // continues numbering from where seeding left off and the quota counter
  // reflects the invoices created this month.
  await db.$transaction(async (tx) => {
    await tx.organization.update({
      where: { id: org.id },
      data: { nextInvoiceNumber: number + created.length },
    });
    const now = new Date();
    const monthKey = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, "0")}`;
    const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
    const monthEnd = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
    const thisMonth = await tx.invoice.count({
      where: { orgId: org.id, createdAt: { gte: monthStart, lt: monthEnd } },
    });
    await tx.usageCounter.upsert({
      where: { orgId_period: { orgId: org.id, period: monthKey } },
      create: { orgId: org.id, period: monthKey, invoicesCreated: thisMonth },
      update: { invoicesCreated: thisMonth },
    });
  });

  let summary = `dev-seed-invoices: created ${created.length} invoices in org "${org.name}" (${org.slug}), numbers ${number}..${number + created.length - 1}`;
  if (withStatuses) {
    summary += ` — DRAFT: ${statusCounts.DRAFT}, SENT: ${statusCounts.SENT}, PAID: ${statusCounts.PAID}`;
  }
  if (spread) {
    summary += ` — PAID spread across 12 months (GBP/USD), SENT: ${statusCounts.SENT}, DRAFT: ${statusCounts.DRAFT}, plan set to PRO`;
  }
  console.log(summary);
}

main().catch((error) => {
  console.error(`dev-seed-invoices: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
});
