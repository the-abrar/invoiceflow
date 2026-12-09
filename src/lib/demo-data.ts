// src/lib/demo-data.ts
// Shared demo-data builder. Deterministic when given a seed and a `now` clock.
// Used by startDemoAction (demo workspace) and by dev-seed scripts.
// All money is integer minor units; totals are recomputed via calcTotals.
import { Prisma, PrismaClient } from "@prisma/client";
import { calcTotals } from "@/lib/money";
import type { Currency } from "@/lib/money";

export type Tx = Omit<PrismaClient, "$connect" | "$disconnect" | "$on" | "$use" | "$extends">;

export interface DemoDataResult {
  orgId: string;
  userId: string;
  clientCount: number;
  invoiceCount: number;
  nextInvoiceNumber: number;
  teammateCount: number;
  invitationCount: number;
}

// ---------------------------------------------------------------------------
// Pure record generation (no DB). Unit-tested for determinism and validity.
export interface DemoClientRecord {
  orgId: string;
  name: string;
  email: string;
  phone: string | null;
  vatNumber: string | null;
  address: string | null;
  notes: string | null;
}
export interface DemoTeammateRecord {
  email: string;
  name: string;
  passwordHash: string;
  isDemo: boolean;
}
export interface DemoInvoiceRecord {
  number: number;
  status: "PAID" | "SENT" | "DRAFT";
  currency: Currency;
  vatBps: number;
  issueDate: Date;
  dueDate: Date;
  paidAt: Date | null;
  clientIndex: number;
}
export interface DemoInvoiceItemRecord {
  invoiceNumber: number;
  description: string;
  quantity: number;
  unitAmount: number;
  position: number;
}
export interface DemoInvoiceEventRecord {
  invoiceNumber: number;
  type: "CREATED" | "SENT" | "PAID";
  actorUserId: string | null;
  meta: Record<string, unknown>;
}
export interface DemoUsageRow {
  period: string;
  invoicesCreated: number;
}

export interface DemoDataRecords {
  orgId: string;
  userId: string;
  clients: DemoClientRecord[];
  teammateUsers: DemoTeammateRecord[];
  teammateMemberships: Array<{ userId: string; orgId: string; role: "MEMBER" }>;
  teammateEmails: string[];
  invitation: {
    email: string;
    role: "MEMBER";
    token: string;
    expiresAt: Date;
  };
  invoices: DemoInvoiceRecord[];
  invoiceItems: DemoInvoiceItemRecord[];
  invoiceEvents: DemoInvoiceEventRecord[];
  usageRows: DemoUsageRow[];
  nextInvoiceNumber: number;
}

function hashSeed(seed: string): number {
  let state = 0;
  for (let i = 0; i < seed.length; i++) {
    state = ((state << 5) - state + seed.charCodeAt(i)) | 0;
  }
  return state || 0x1234567;
}

function createSeededRandom(seed: string) {
  let state = hashSeed(seed);
  return () => {
    state = (state * 1103515245 + 12345) >>> 0;
    return state / 0xffffffff;
  };
}

function pick<T>(rng: () => number, arr: T[]): T {
  return arr[Math.floor(rng() * arr.length)];
}

function seededRandomString(rng: () => number, length: number): string {
  const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
  let s = "";
  for (let i = 0; i < length; i++) {
    s += chars[Math.floor(rng() * chars.length)];
  }
  return s;
}

function startOfMonthUTC(d: Date): Date {
  const result = new Date(d);
  result.setUTCDate(1);
  result.setUTCHours(0, 0, 0, 0);
  return result;
}

function addMonthsUTC(d: Date, n: number): Date {
  const result = new Date(d);
  result.setUTCMonth(result.getUTCMonth() + n);
  return result;
}

function monthKeyUTC(d: Date): string {
  const y = d.getUTCFullYear();
  const m = d.getUTCMonth() + 1;
  return `${y}-${String(m).padStart(2, "0")}`;
}

const TOTAL_INVOICES = 30;
const CURRENCIES: Currency[] = ["GBP", "USD"];
const CLIENT_NAMES = [
  "Northstar Logistics Ltd",
  "Vanguard Digital",
  "Kestrel Studio",
  "Apex Cloud Systems",
  "Meridian Retail Group",
  "Pinnacle Consulting",
];
const CLIENT_EMAILS = [
  "billing@northstar.example.com",
  "ops@vanguard.example.com",
  "hello@kestrel.example.com",
  "accounts@apexcloud.example.com",
  "finance@meridian.example.com",
  "billing@pinnacle.example.com",
];
const TEAMMATE_EMAILS_BASE = ["sam", "rio"];
const TEAMMATE_NAMES = ["Sam Rivera", "Rio Chen"];
const INVOICE_DESCS = ["Consulting", "Hosting", "Design", "License", "Support", "Retainer"];

const CLIENT_DETAILS: Array<{ phone: string; vatNumber: string; address: string }> = [
  {
    phone: "+44 161 234 5678",
    vatNumber: "GB123456789",
    address: "Unit 5, Trafford Park, Manchester, M17 1QY",
  },
  {
    phone: "+44 20 7123 4567",
    vatNumber: "GB234567890",
    address: "4th Floor, 123 Finsbury Pavement, London, EC2A 1AF",
  },
  {
    phone: "+44 141 123 4567",
    vatNumber: "GB345678901",
    address: "Studio 7, The Briggait, Glasgow, G1 4LZ",
  },
  {
    phone: "+44 117 123 4567",
    vatNumber: "GB456789012",
    address: "Unit 3, Bristol Temple Quarter, Bristol, BS1 6DX",
  },
  {
    phone: "+44 151 123 4567",
    vatNumber: "GB567890123",
    address: "15 Castle Street, Liverpool, L2 6TA",
  },
  {
    phone: "+44 121 123 4567",
    vatNumber: "GB678901234",
    address: "Suite 200, 1 Chamberlain Square, Birmingham, B3 3AX",
  },
];

export function buildDemoDataRecords({
  orgId,
  userId,
  now,
  seed,
}: {
  orgId: string;
  userId: string;
  now: Date;
  seed: string;
}): DemoDataRecords {
  const rng = createSeededRandom(seed);

  // ---- Clients (6) with complete contact and tax details ----
  const clients: DemoClientRecord[] = CLIENT_NAMES.map((name, i) => {
    const details = CLIENT_DETAILS[i] ?? CLIENT_DETAILS[CLIENT_DETAILS.length - 1];
    return {
      orgId,
      name,
      email: CLIENT_EMAILS[i],
      phone: details.phone,
      vatNumber: details.vatNumber,
      address: details.address,
      notes: null,
    };
  });

  // ---- Teammates (2 extra users, MEMBER, isDemo) ----
  const teammateEmails = TEAMMATE_EMAILS_BASE.map((base) => `${base}-${seed}@demo.invalid`);
  const teammateUsers: DemoTeammateRecord[] = teammateEmails.map((email, i) => ({
    email,
    name: TEAMMATE_NAMES[i] ?? `Teammate ${i + 1}`,
    passwordHash: "$2a$12$" + seededRandomString(rng, 53),
    isDemo: true,
  }));
  const teammateMemberships: DemoDataRecords["teammateMemberships"] = [];

  // ---- Invoices (~30 over last 12 months) ----
  const statuses: Array<{ status: "PAID" | "SENT" | "DRAFT"; weight: number }> = [
    { status: "PAID", weight: 12 },
    { status: "SENT", weight: 8 },
    { status: "SENT", weight: 6 },
    { status: "DRAFT", weight: 4 },
  ];

  const monthInvoiceCounts: Record<string, number> = {};
  const paidAtMonthCounts: Record<string, number> = {};

  const invoices: DemoInvoiceRecord[] = [];
  for (let i = 0; i < TOTAL_INVOICES; i++) {
    const number = i + 1;
    let status: "PAID" | "SENT" | "DRAFT";
    let monthsAgo: number;
    let paidAt: Date | null = null;
    if (i < 12) {
      // Guarantee at least one paid invoice in each of the last 12 months so the
      // revenue chart renders a bar for every month.
      status = "PAID";
      monthsAgo = i;
    } else {
      const statusPick = pick(rng, statuses);
      status = statusPick.status;
      monthsAgo = Math.floor(rng() * 12);
    }
    const currency = pick(rng, CURRENCIES);
    const vatBps = rng() < 0.8 ? 2000 : 0;
    const issueMonth = addMonthsUTC(startOfMonthUTC(now), -monthsAgo);
    const issueDay = 1 + Math.floor(rng() * 25);
    const issueDate = new Date(issueMonth);
    issueDate.setUTCDate(issueDay);
    const dueDate = new Date(issueDate);
    dueDate.setUTCDate(issueDate.getUTCDate() + (rng() < 0.7 ? 14 : 30));
    if (status === "PAID") {
      // Paid within the same calendar month as issued, always after issueDate.
      const paidDay = Math.min(28, issueDay + 1 + Math.floor(rng() * 4));
      paidAt = new Date(issueMonth);
      paidAt.setUTCDate(paidDay);
    }
    const im = monthKeyUTC(issueDate);
    monthInvoiceCounts[im] = (monthInvoiceCounts[im] ?? 0) + 1;
    if (paidAt) {
      const pm = monthKeyUTC(paidAt);
      paidAtMonthCounts[pm] = (paidAtMonthCounts[pm] ?? 0) + 1;
    }
    invoices.push({
      number,
      status,
      currency,
      vatBps,
      issueDate,
      dueDate,
      paidAt,
      clientIndex: Math.floor(rng() * CLIENT_NAMES.length),
    });
  }

  const invoiceItems: DemoInvoiceItemRecord[] = [];
  const invoiceEvents: DemoInvoiceEventRecord[] = [];

  for (const h of invoices) {
    const itemRng = createSeededRandom(`${seed}-items-${h.number}`);
    const itemCount = 1 + Math.floor(itemRng() * 3);
    const items: Array<{ description: string; quantity: number; unitAmount: number }> = [];
    for (let j = 0; j < itemCount; j++) {
      items.push({
        description: pick(itemRng, INVOICE_DESCS),
        quantity: 1 + Math.floor(itemRng() * 5),
        unitAmount: 5000 + Math.floor(itemRng() * 95000),
      });
    }
    // Totals are well-formed (validate via calcTotals).
    calcTotals(items, h.vatBps);
    for (let j = 0; j < items.length; j++) {
      invoiceItems.push({
        invoiceNumber: h.number,
        description: items[j].description,
        quantity: items[j].quantity,
        unitAmount: items[j].unitAmount,
        position: j,
      });
    }

    invoiceEvents.push({
      invoiceNumber: h.number,
      type: "CREATED",
      actorUserId: userId,
      meta: { source: "manual", createdAt: h.issueDate.toISOString() },
    });
    if (h.status === "SENT" || h.status === "PAID") {
      invoiceEvents.push({
        invoiceNumber: h.number,
        type: "SENT",
        actorUserId: userId,
        meta: { source: "manual", sentAt: new Date(h.issueDate.getTime() + 86400000).toISOString() },
      });
    }
    if (h.status === "PAID") {
      invoiceEvents.push({
        invoiceNumber: h.number,
        type: "PAID",
        actorUserId: userId,
        meta: { source: "manual", paidAt: h.paidAt!.toISOString() },
      });
    }
  }

  const usageRows: DemoUsageRow[] = [];
  const allMonths = new Set<string>();
  for (const k of Object.keys(paidAtMonthCounts)) allMonths.add(k);
  for (const k of Object.keys(monthInvoiceCounts)) allMonths.add(k);
  for (const period of allMonths) {
    usageRows.push({ period, invoicesCreated: monthInvoiceCounts[period] ?? 0 });
  }

  const invitation = {
    email: "future-hire@example.com",
    role: "MEMBER" as const,
    token: seededRandomString(rng, 64),
    expiresAt: addMonthsUTC(now, 1),
  };

  return {
    orgId,
    userId,
    clients,
    teammateUsers,
    teammateMemberships,
    teammateEmails,
    invitation,
    invoices,
    invoiceItems,
    invoiceEvents,
    usageRows,
    nextInvoiceNumber: TOTAL_INVOICES + 1,
  };
}

// ---------------------------------------------------------------------------
// Persist all demo data for one demo org inside `tx`.
export async function buildDemoData(
  tx: Tx,
  { orgId, userId, now, seed }: { orgId: string; userId: string; now: Date; seed: string },
): Promise<DemoDataResult> {
  const records = buildDemoDataRecords({ orgId, userId, now, seed });

  await tx.client.createMany({ data: records.clients });

  const createdClients = await tx.client.findMany({
    where: { orgId },
    select: { id: true },
    orderBy: { name: "asc" },
  });
  if (createdClients.length !== CLIENT_NAMES.length) {
    throw new Error("demo-data: expected 8 clients to exist");
  }

  await tx.user.createMany({ data: records.teammateUsers });
  const persistedTeammates = await tx.user.findMany({
    where: { email: { in: records.teammateEmails }, isDemo: true },
    select: { id: true },
  });
  await tx.membership.createMany({
    data: persistedTeammates.map((u) => ({ userId: u.id, orgId, role: "MEMBER" })),
  });

  await tx.invoice.createMany({
    data: records.invoices.map((inv) => ({
      orgId,
      clientId: createdClients[inv.clientIndex].id,
      number: inv.number,
      status: inv.status,
      currency: inv.currency,
      vatBps: inv.vatBps,
      issueDate: inv.issueDate,
      dueDate: inv.dueDate,
      notes: null,
      paidAt: inv.paidAt,
    })),
  });

  // Map record-level invoice numbers to real persisted ids.
  const persistedInvoices = await tx.invoice.findMany({
    where: { orgId },
    select: { id: true, number: true, status: true },
    orderBy: { number: "asc" },
  });
  const invoiceIdByNumber = new Map(persistedInvoices.map((inv) => [inv.number, inv.id]));

  const dbInvoiceItems = records.invoiceItems.map((it) => {
    const invoiceId = invoiceIdByNumber.get(it.invoiceNumber)!;
    return { invoiceId, description: it.description, quantity: it.quantity, unitAmount: it.unitAmount, position: it.position };
  });
  await tx.invoiceItem.createMany({ data: dbInvoiceItems });

  const dbInvoiceEvents = records.invoiceEvents.map((ev) => ({
    orgId,
    invoiceId: invoiceIdByNumber.get(ev.invoiceNumber)!,
    type: ev.type,
    actorUserId: ev.actorUserId,
    meta: ev.meta as Prisma.InputJsonValue,
  }));
  await tx.invoiceEvent.createMany({ data: dbInvoiceEvents });

  await tx.membership.createMany({
    data: records.teammateMemberships,
  });

  await tx.invitation.create({
    data: {
      orgId,
      email: records.invitation.email,
      role: records.invitation.role,
      token: records.invitation.token,
      expiresAt: records.invitation.expiresAt,
    },
  });

  await tx.usageCounter.createMany({
    data: records.usageRows.map((r) => ({ orgId, period: r.period, invoicesCreated: r.invoicesCreated })),
    skipDuplicates: true,
  });

  await tx.organization.update({
    where: { id: orgId },
    data: { nextInvoiceNumber: records.nextInvoiceNumber },
  });

  return {
    orgId,
    userId,
    clientCount: CLIENT_NAMES.length,
    invoiceCount: TOTAL_INVOICES,
    nextInvoiceNumber: records.nextInvoiceNumber,
    teammateCount: TEAMMATE_EMAILS_BASE.length,
    invitationCount: 1,
  };
}

// ---------------------------------------------------------------------------
// Pure selection logic for expired demos (unit-tested, no DB).
export interface DemoOrgRow {
  id: string;
  isDemo: boolean;
  demoExpiresAt: Date | null;
}
export interface DemoUserRow {
  id: string;
  isDemo: boolean;
}
export interface DemoMembershipRow {
  userId: string;
  orgId: string;
}

export function selectExpiredDemos(
  orgs: DemoOrgRow[],
  users: DemoUserRow[],
  memberships: DemoMembershipRow[],
  now: Date,
): { orgIds: string[]; userIds: string[] } {
  const nowMs = now.getTime();
  const expiredOrgIds = orgs
    .filter((o) => o.isDemo && o.demoExpiresAt != null && o.demoExpiresAt.getTime() < nowMs)
    .map((o) => o.id);
  const expiredOrgSet = new Set(expiredOrgIds);

  const membershipsByUser = new Map<string, Set<string>>();
  for (const m of memberships) {
    let s = membershipsByUser.get(m.userId);
    if (!s) {
      s = new Set();
      membershipsByUser.set(m.userId, s);
    }
    s.add(m.orgId);
  }

  const userIdsToDelete: string[] = [];
  for (const u of users) {
    if (!u.isDemo) continue;
    const orgsOfUser = membershipsByUser.get(u.id) ?? new Set();
    const remaining = [...orgsOfUser].filter((oid) => !expiredOrgSet.has(oid));
    if (remaining.length === 0) {
      userIdsToDelete.push(u.id);
    }
  }
  return { orgIds: expiredOrgIds, userIds: userIdsToDelete };
}
