// src/tests/integration/invoice-lifecycle.test.ts
// Invoice status lifecycle integration tests against the isolated Neon `test`
// branch. Mocks @/lib/auth, next/cache, next/navigation and @/lib/email
// (Resend must NEVER be called in tests).
//
// Runs sequentially (fileParallelism: false) against TEST_DATABASE_URL.
// Seeds unique users/orgs per run and cleans up only the rows it creates.
import { describe, it, expect, beforeAll, afterAll, afterEach, vi, beforeEach } from "vitest";

vi.mock("@/lib/auth", () => ({
  auth: vi.fn(),
}));
vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
}));
vi.mock("next/navigation", () => ({
  redirect: vi.fn((url: string) => {
    throw new Error(`REDIRECT_TO:${url}`);
  }),
}));
vi.mock("@/lib/email", () => ({
  sendInvoiceEmail: vi.fn(),
}));

import { auth } from "@/lib/auth";
import { tenantDb } from "@/lib/tenant-db";
import { db } from "@/lib/db";
import { sendInvoiceEmail } from "@/lib/email";
import { getInvoicesForOrg } from "@/app/dashboard/[orgSlug]/invoices/loader";
import {
  sendInvoiceAction,
  resendInvoiceEmailAction,
  markPaidAction,
  revertPaidAction,
} from "@/app/dashboard/[orgSlug]/invoices/status-actions";
import {
  updateInvoiceAction,
  deleteInvoiceAction,
} from "@/app/dashboard/[orgSlug]/invoices/actions";
import { markInvoicePaid } from "@/lib/invoice-status";
import type { OrgAccessSuccess } from "@/lib/tenant";
import type { Mock } from "vitest";

const PASSWORD = "Test1234";
const RUN_SUFFIX = `${Date.now()}-${Math.floor(Math.random() * 10000)}`;
let emailSeq = 0;
const mkEmail = (name: string) => `${name}.${emailSeq++}.${RUN_SUFFIX}@example.com`;
const mkSlug = (name: string) => `${name}-${RUN_SUFFIX}`;

const mockAuth = auth as unknown as Mock;
const mockSendInvoiceEmail = sendInvoiceEmail as unknown as Mock;

let invoiceNumberSeq = 0;

function setSession(user: { id: string; email: string; name: string | null }) {
  mockAuth.mockResolvedValue({ user });
}
function clearSession() {
  mockAuth.mockResolvedValue(null);
}

function ctxFor(org: { id: string; name: string; slug: string }, userId: string, role: "OWNER" | "MEMBER"): OrgAccessSuccess {
  return {
    ok: true,
    userId,
    role,
    org: { id: org.id, name: org.name, slug: org.slug, isDemo: false, demoExpiresAt: null, plan: "FREE", defaultCurrency: "GBP" },
  };
}

let hash: string;
let ownerA: { id: string; email: string; name: string | null };
let memberA: { id: string; email: string; name: string | null };
let ownerB: { id: string; email: string; name: string | null };
let nonMember: { id: string; email: string; name: string | null };
let orgA: { id: string; name: string; slug: string };
let orgB: { id: string; name: string; slug: string };
let clientA: { id: string; name: string; email: string };
let clientB: { id: string; name: string; email: string };

const cleanupUsers: string[] = [];
const cleanupOrgs: string[] = [];
const cleanupClients: string[] = [];
const cleanupInvoices: string[] = [];
const cleanupEvents: string[] = [];

// Invoices created within the current test, cleaned up after each test so
// later tests (especially tab/count assertions) start from a clean org.
const testInvoices: string[] = [];

beforeEach(() => {
  mockSendInvoiceEmail.mockClear();
  mockSendInvoiceEmail.mockResolvedValue({ ok: true });
});

afterEach(async () => {
  // Clean every invoice (and its items/events) created in this test's orgs so
  // later tests start from a clean slate. Swallow errors on individual models
  // so one failure doesn't block the rest of the cleanup.
  const safeDeleteMany = (model: keyof typeof db, where: Record<string, unknown>) => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return (db as any)[model].deleteMany({ where }).catch(() => undefined);
  };
  const orgIds = [orgA?.id, orgB?.id].filter(Boolean) as string[];
  for (const orgId of orgIds) {
    await safeDeleteMany("invoiceEvent", { orgId });
    await safeDeleteMany("invoiceItem", { invoice: { orgId } });
    await safeDeleteMany("invoice", { orgId });
  }
  testInvoices.length = 0;
});

async function createRawInvoice(orgId: string, clientId: string, overrides: {
  number?: number;
  status?: string;
  currency?: string;
  vatBps?: number;
  issueDate?: Date;
  dueDate?: Date;
  sentAt?: Date | null;
  paidAt?: Date | null;
  paymentNote?: string | null;
  emailCount?: number;
  lastEmailedAt?: Date | null;
  notes?: string | null;
  itemDescription?: string;
  itemQuantity?: number;
  itemUnitAmount?: number;
} = {}): Promise<string> {
  const {
    number = ++invoiceNumberSeq,
    status = "DRAFT",
    currency = "GBP",
    vatBps = 2000,
    issueDate = new Date(Date.UTC(2026, 0, 10)),
    dueDate = new Date(Date.UTC(2027, 0, 15)),
    itemDescription = "Consulting",
    itemQuantity = 1,
    itemUnitAmount = 5000,
  } = overrides;
  const invoice = await db.invoice.create({
    data: {
      orgId,
      clientId,
      number,
      status: status as "DRAFT" | "SENT" | "PAID" | "OVERDUE",
      currency,
      vatBps,
      issueDate,
      dueDate,
      sentAt: overrides.sentAt ?? null,
      paidAt: overrides.paidAt ?? null,
      paymentNote: overrides.paymentNote ?? null,
      emailCount: overrides.emailCount ?? 0,
      lastEmailedAt: overrides.lastEmailedAt ?? null,
      notes: overrides.notes ?? null,
      items: {
        create: [{ description: itemDescription, quantity: itemQuantity, unitAmount: itemUnitAmount, position: 0 }],
      },
    },
    select: { id: true },
  });
  // Create events consistent with the status so timeline assertions work.
  await db.invoiceEvent.create({
    data: { orgId, invoiceId: invoice.id, type: "CREATED", actorUserId: null, meta: {} },
  });
  if (status === "SENT" || status === "PAID") {
    await db.invoiceEvent.create({
      data: { orgId, invoiceId: invoice.id, type: "SENT", actorUserId: null, meta: {} },
    });
  }
  if (status === "PAID") {
    await db.invoiceEvent.create({
      data: {
        orgId,
        invoiceId: invoice.id,
        type: "PAID",
        actorUserId: null,
        meta: { source: "manual" },
      },
    });
  }
  cleanupInvoices.push(invoice.id);
  testInvoices.push(invoice.id);
  return invoice.id;
}

async function createRawEvent(orgId: string, invoiceId: string, type: string, actorUserId: string | null = null): Promise<void> {
  const event = await db.invoiceEvent.create({
    data: { orgId, invoiceId, type: type as "CREATED" | "SENT" | "EMAIL_SENT" | "EMAIL_FAILED" | "PAID" | "REVERTED", actorUserId, meta: {} },
    select: { id: true },
  });
  cleanupEvents.push(event.id);
}

async function getInvoice(id: string) {
  const rows = await db.invoice.findMany({ where: { id }, take: 1 });
  return rows[0] ?? null;
}

function sendForm(sendEmail = "on", message = "", markSentAnyway = ""): FormData {
  const fd = new FormData();
  fd.set("sendEmail", sendEmail);
  fd.set("message", message);
  fd.set("markSentAnyway", markSentAnyway);
  return fd;
}

function paidForm(paidDate: string, paymentNote = ""): FormData {
  const fd = new FormData();
  fd.set("paidDate", paidDate);
  fd.set("paymentNote", paymentNote);
  return fd;
}

beforeAll(async () => {
  const bcrypt = await import("bcryptjs");
  hash = await bcrypt.default.hash(PASSWORD, 12);

  ownerA = await db.user.create({ data: { email: mkEmail("owner-a"), name: "Owner A", passwordHash: hash } });
  memberA = await db.user.create({ data: { email: mkEmail("member-a"), name: "Member A", passwordHash: hash } });
  ownerB = await db.user.create({ data: { email: mkEmail("owner-b"), name: "Owner B", passwordHash: hash } });
  nonMember = await db.user.create({ data: { email: mkEmail("non-member"), name: "Non Member", passwordHash: hash } });
  cleanupUsers.push(ownerA.id, memberA.id, ownerB.id, nonMember.id);

  orgA = await db.organization.create({ data: { name: `Org A ${RUN_SUFFIX}`, slug: mkSlug("org-a"), plan: "FREE", defaultCurrency: "GBP" } });
  orgB = await db.organization.create({ data: { name: `Org B ${RUN_SUFFIX}`, slug: mkSlug("org-b"), plan: "FREE", defaultCurrency: "GBP" } });
  cleanupOrgs.push(orgA.id, orgB.id);

  await db.membership.create({ data: { userId: ownerA.id, orgId: orgA.id, role: "OWNER" } });
  await db.membership.create({ data: { userId: memberA.id, orgId: orgA.id, role: "MEMBER" } });
  await db.membership.create({ data: { userId: ownerB.id, orgId: orgB.id, role: "OWNER" } });

  clientA = await db.client.create({ data: { orgId: orgA.id, name: "Org A Client", email: mkEmail("client-a") } });
  clientB = await db.client.create({ data: { orgId: orgB.id, name: "Org B Client", email: mkEmail("client-b") } });
  cleanupClients.push(clientA.id, clientB.id);
});

afterAll(async () => {
  const isString = (x: unknown): x is string => typeof x === "string" && x.length > 0;
  const safeDeleteMany = (model: keyof typeof db, where: Record<string, unknown>) => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return (db as any)[model].deleteMany({ where }).catch(() => undefined);
  };
  safeDeleteMany("invoiceEvent", { id: { in: cleanupEvents.filter(isString) } });
  safeDeleteMany("invoiceItem", { invoiceId: { in: cleanupInvoices.filter(isString) } });
  safeDeleteMany("invoice", { id: { in: cleanupInvoices.filter(isString) } });
  safeDeleteMany("client", { id: { in: cleanupClients.filter(isString) } });
  safeDeleteMany("membership", { orgId: { in: cleanupOrgs.filter(isString) } });
  safeDeleteMany("organization", { id: { in: cleanupOrgs.filter(isString) } });
  safeDeleteMany("user", { id: { in: cleanupUsers.filter(isString) } });
});

describe("invoice lifecycle (Neon test branch)", () => {
  it("case 1: OWNER and MEMBER can send a DRAFT invoice: SENT, sentAt, emailCount 1, SENT + EMAIL_SENT events, stored client email, server totals", async () => {
    const draftId = await createRawInvoice(orgA.id, clientA.id, { status: "DRAFT" });

    setSession(ownerA);
    const result = await sendInvoiceAction(orgA.slug, draftId, null, sendForm());
    expect(result.ok).toBe(true);

    const invoice = await db.invoice.findFirst({ where: { id: draftId } });
    expect(invoice?.status).toBe("SENT");
    expect(invoice?.sentAt).not.toBeNull();
    expect(invoice?.emailCount).toBe(1);

    const events = await db.invoiceEvent.findMany({ where: { invoiceId: draftId }, orderBy: { createdAt: "asc" } });
    const types = events.map((e) => e.type);
    expect(types).toContain("CREATED");
    expect(types).toContain("SENT");
    expect(types).toContain("EMAIL_SENT");

    expect(mockSendInvoiceEmail).toHaveBeenCalledTimes(1);
    const call = mockSendInvoiceEmail.mock.calls[0][0];
    expect(call.to).toBe(clientA.email); // stored client email, never from formData
    expect(call.total).toBe(6000); // server-computed total (1 item * 5000 + 20% VAT)
    expect(call.items[0].description).toBe("Consulting");

    // MEMBER can also send.
    const draftId2 = await createRawInvoice(orgA.id, clientA.id, { status: "DRAFT" });
    setSession(memberA);
    const result2 = await sendInvoiceAction(orgA.slug, draftId2, null, sendForm());
    expect(result2.ok).toBe(true);
    const invoice2 = await db.invoice.findFirst({ where: { id: draftId2 } });
    expect(invoice2?.status).toBe("SENT");
  });

  it("case 2: forged to/recipient/orgId/status/total in formData are ignored", async () => {
    const draftId = await createRawInvoice(orgA.id, clientA.id, { status: "DRAFT" });
    setSession(ownerA);

    const fd = sendForm();
    fd.set("to", "attacker@example.com");
    fd.set("recipient", "attacker@example.com");
    fd.set("orgId", orgB.id);
    fd.set("status", "PAID");
    fd.set("total", "999999999");

    const result = await sendInvoiceAction(orgA.slug, draftId, null, fd);
    expect(result.ok).toBe(true);

    const invoice = await db.invoice.findFirst({ where: { id: draftId } });
    expect(invoice?.status).toBe("SENT");
    expect(invoice?.orgId).toBe(orgA.id);

    const call = mockSendInvoiceEmail.mock.calls[0][0];
    expect(call.to).toBe(clientA.email); // stored client email, not forged
  });

  it("case 3: non-member NOT_FOUND, unauthenticated UNAUTHENTICATED, cross-org NOT_FOUND; nothing changes", async () => {
    const draftId = await createRawInvoice(orgA.id, clientA.id, { status: "DRAFT" });
    const orgBDraftId = await createRawInvoice(orgB.id, clientB.id, { status: "DRAFT" });

    // Non-member of Org A.
    setSession(nonMember);
    const nonMemberResult = await sendInvoiceAction(orgA.slug, draftId, null, sendForm());
    expect(nonMemberResult.error).toBe("NOT_FOUND");

    // Unauthenticated.
    clearSession();
    const unauthResult = await sendInvoiceAction(orgA.slug, draftId, null, sendForm());
    expect(unauthResult.error).toBe("UNAUTHENTICATED");

    // Org A user sending Org B's invoice -> NOT_FOUND.
    setSession(ownerA);
    const crossOrgResult = await sendInvoiceAction(orgA.slug, orgBDraftId, null, sendForm());
    expect(crossOrgResult.error).toBe("NOT_FOUND");

    // Nothing changed: Org A invoice still DRAFT, Org B unchanged.
    const invA = await db.invoice.findFirst({ where: { id: draftId } });
    const invB = await db.invoice.findFirst({ where: { id: orgBDraftId } });
    expect(invA?.status).toBe("DRAFT");
    expect(invA?.emailCount).toBe(0);
    expect(invB?.status).toBe("DRAFT");
    expect(invB?.emailCount).toBe(0);

    const eventsA = await db.invoiceEvent.count({ where: { invoiceId: draftId } });
    const eventsB = await db.invoiceEvent.count({ where: { invoiceId: orgBDraftId } });
    expect(eventsA).toBe(1); // only CREATED
    expect(eventsB).toBe(1); // only CREATED
  });

  it("case 4: email failure keeps DRAFT, writes EMAIL_FAILED, offers mark-as-sent-anyway", async () => {
    const draftId = await createRawInvoice(orgA.id, clientA.id, { status: "DRAFT" });
    setSession(ownerA);

    mockSendInvoiceEmail.mockResolvedValueOnce({ ok: false, error: "SMTP failure" });

    const result = await sendInvoiceAction(orgA.slug, draftId, null, sendForm());
    expect(result.ok).toBe(false);
    expect(result.error).toBe("EMAIL_FAILED");
    expect(result.canMarkSentAnyway).toBe(true);

    const invoice = await db.invoice.findFirst({ where: { id: draftId } });
    expect(invoice?.status).toBe("DRAFT");
    expect(invoice?.emailCount).toBe(0);

    const failedEvent = await db.invoiceEvent.findFirst({
      where: { invoiceId: draftId, type: "EMAIL_FAILED" },
    });
    expect(failedEvent).not.toBeNull();
    expect((failedEvent?.meta as { to?: string })?.to).toContain("***");

    // Mark as sent anyway -> SENT, emailCount 0, SENT event, no EMAIL_SENT.
    const result2 = await sendInvoiceAction(orgA.slug, draftId, null, sendForm("off", "", "true"));
    expect(result2.ok).toBe(true);
    const invoice2 = await db.invoice.findFirst({ where: { id: draftId } });
    expect(invoice2?.status).toBe("SENT");
    expect(invoice2?.emailCount).toBe(0);
    const sentEvents = await db.invoiceEvent.count({ where: { invoiceId: draftId, type: "SENT" } });
    const emailSentEvents = await db.invoiceEvent.count({ where: { invoiceId: draftId, type: "EMAIL_SENT" } });
    expect(sentEvents).toBe(1);
    expect(emailSentEvents).toBe(0);
  });

  it("case 5: sending a non-DRAFT or zero-subtotal invoice is rejected", async () => {
    const sentId = await createRawInvoice(orgA.id, clientA.id, { status: "SENT" });
    const paidId = await createRawInvoice(orgA.id, clientA.id, { status: "PAID" });
    const zeroId = await createRawInvoice(orgA.id, clientA.id, {
      status: "DRAFT",
      itemUnitAmount: 0,
      itemQuantity: 1,
    });
    setSession(ownerA);

    const resSent = await sendInvoiceAction(orgA.slug, sentId, null, sendForm());
    expect(resSent.error).toBe("NOT_SENDABLE");

    const resPaid = await sendInvoiceAction(orgA.slug, paidId, null, sendForm());
    expect(resPaid.error).toBe("NOT_SENDABLE");

    const resZero = await sendInvoiceAction(orgA.slug, zeroId, null, sendForm());
    expect(resZero.error).toBe("NOT_SENDABLE");

    expect((await getInvoice(sentId))?.status).toBe("SENT");
    expect((await getInvoice(paidId))?.status).toBe("PAID");
    expect((await getInvoice(zeroId))?.status).toBe("DRAFT");
  });

  it("case 6: rate limit: second send/resend within 60s refused; cap of 10 emails per invoice", async () => {
    const now = new Date();
    const draftId = await createRawInvoice(orgA.id, clientA.id, {
      status: "DRAFT",
      lastEmailedAt: now, // within the last 60 seconds
    });
    const check0 = await getInvoice(draftId);
    expect(check0?.status).toBe("DRAFT");
    setSession(ownerA);

    const res = await sendInvoiceAction(orgA.slug, draftId, null, sendForm());
    expect(res.error).toBe("RATE_LIMITED");
    const check1 = await getInvoice(draftId);
    expect(check1?.status).toBe("DRAFT");

    // Resend email on a SENT invoice with recent lastEmailedAt -> refused.
    const sentId = await createRawInvoice(orgA.id, clientA.id, {
      status: "SENT",
      lastEmailedAt: now,
    });
    const res2 = await resendInvoiceEmailAction(orgA.slug, sentId, null, sendForm());
    expect(res2.error).toBe("RATE_LIMITED");

    // Cap of 10 emails per invoice.
    const cappedId = await createRawInvoice(orgA.id, clientA.id, {
      status: "DRAFT",
      emailCount: 10,
    });
    const res3 = await sendInvoiceAction(orgA.slug, cappedId, null, sendForm());
    expect(res3.error).toBe("RATE_LIMITED");
  });

  it("case 7: concurrency: two simultaneous sends -> one transition, one SENT event; two simultaneous mark-paid -> one PAID event", async () => {
    const draftId = await createRawInvoice(orgA.id, clientA.id, { status: "DRAFT" });
    setSession(ownerA);

    const [r1, r2] = await Promise.all([
      sendInvoiceAction(orgA.slug, draftId, null, sendForm()),
      sendInvoiceAction(orgA.slug, draftId, null, sendForm()),
    ]);
    const outcomes = [r1, r2].map((r) => (r.ok ? "ok" : r.error));
    expect(outcomes.filter((o) => o === "ok")).toHaveLength(1);
    expect(outcomes.filter((o) => o === "STALE_STATUS")).toHaveLength(1);
    // Neither call throws (no unhandled error).
    const sentEvents = await db.invoiceEvent.count({ where: { invoiceId: draftId, type: "SENT" } });
    expect(sentEvents).toBe(1);

    const invoice = await db.invoice.findFirst({ where: { id: draftId } });
    expect(invoice?.status).toBe("SENT");
    expect(invoice?.emailCount).toBe(1);

    // Two simultaneous mark-paid on a SENT invoice.
    const paidId = await createRawInvoice(orgA.id, clientA.id, { status: "SENT" });
    const [p1, p2] = await Promise.all([
      markPaidAction(orgA.slug, paidId, null, paidForm("2026-02-15")),
      markPaidAction(orgA.slug, paidId, null, paidForm("2026-02-16")),
    ]);
    const pOutcomes = [p1, p2].map((r) => (r.ok ? (r as { alreadyPaid?: boolean }).alreadyPaid ? "alreadyPaid" : "ok" : r.error));
    expect(pOutcomes.filter((o) => o === "ok")).toHaveLength(1);
    expect(pOutcomes.filter((o) => o === "alreadyPaid")).toHaveLength(1);
    const paidEvents = await db.invoiceEvent.count({ where: { invoiceId: paidId, type: "PAID" } });
    expect(paidEvents).toBe(1);
    const paidInvoice = await db.invoice.findFirst({ where: { id: paidId } });
    expect(paidInvoice?.status).toBe("PAID");
  });

  it("case 8: mark paid: date and note; DRAFT rejected; future/before-issue rejected", async () => {
    const sentId = await createRawInvoice(orgA.id, clientA.id, {
      status: "SENT",
      issueDate: new Date(Date.UTC(2026, 0, 10)),
    });
    const draftId = await createRawInvoice(orgA.id, clientA.id, { status: "DRAFT" });
    setSession(memberA); // MEMBER can mark paid

    const res = await markPaidAction(orgA.slug, sentId, null, paidForm("2026-02-15", "Bank transfer ref 123"));
    expect(res.ok).toBe(true);
    const invoice = await db.invoice.findFirst({ where: { id: sentId } });
    expect(invoice?.status).toBe("PAID");
    expect(invoice?.paidAt?.getUTCFullYear()).toBe(2026);
    expect(invoice?.paidAt?.getUTCMonth()).toBe(1); // Feb
    expect(invoice?.paidAt?.getUTCDate()).toBe(15);
    expect(invoice?.paymentNote).toBe("Bank transfer ref 123");
    const paidEvent = await db.invoiceEvent.findFirst({ where: { invoiceId: sentId, type: "PAID" } });
    expect(paidEvent).not.toBeNull();

    // DRAFT cannot be marked paid.
    const resDraft = await markPaidAction(orgA.slug, draftId, null, paidForm("2026-02-15"));
    expect(resDraft.error).toBe("NOT_SENDABLE");

    // Future paidDate rejected (fresh SENT invoice).
    const sentFuture = await createRawInvoice(orgA.id, clientA.id, {
      status: "SENT",
      issueDate: new Date(Date.UTC(2026, 0, 10)),
    });
    const resFuture = await markPaidAction(orgA.slug, sentFuture, null, paidForm("2030-01-01"));
    expect(resFuture.ok).toBeFalsy();
    expect(resFuture.fieldErrors?.paidDate).toBeDefined();

    // Date before issueDate rejected (fresh SENT invoice).
    const sentBefore = await createRawInvoice(orgA.id, clientA.id, {
      status: "SENT",
      issueDate: new Date(Date.UTC(2026, 0, 10)),
    });
    const resBefore = await markPaidAction(orgA.slug, sentBefore, null, paidForm("2026-01-09"));
    expect(resBefore.ok).toBeFalsy();
    expect(resBefore.fieldErrors?.paidDate).toBeDefined();
  });

  it("case 9: markInvoicePaid idempotent (one PAID event, alreadyPaid true) and works with source 'stripe' without an actor", async () => {
    const paidId = await createRawInvoice(orgA.id, clientA.id, { status: "SENT" });

    const r1 = await markInvoicePaid(db, {
      orgId: orgA.id,
      invoiceId: paidId,
      paidAt: new Date(Date.UTC(2026, 1, 15)),
      paymentNote: "Wire",
      source: "stripe",
      now: new Date(Date.UTC(2026, 1, 15)),
    });
    expect(r1.ok).toBe(true);
    expect((r1 as { alreadyPaid?: boolean }).alreadyPaid).toBeUndefined();

    const r2 = await markInvoicePaid(db, {
      orgId: orgA.id,
      invoiceId: paidId,
      paidAt: new Date(Date.UTC(2026, 1, 15)),
      source: "stripe",
      now: new Date(Date.UTC(2026, 1, 15)),
    });
    expect(r2.ok).toBe(true);
    expect((r2 as { alreadyPaid?: boolean }).alreadyPaid).toBe(true);

    const paidEvents = await db.invoiceEvent.count({ where: { invoiceId: paidId, type: "PAID" } });
    expect(paidEvents).toBe(1);
    const invoice = await db.invoice.findFirst({ where: { id: paidId } });
    expect(invoice?.status).toBe("PAID");
    expect(invoice?.paymentNote).toBe("Wire");
  });

  it("case 10: revert: MEMBER forbidden, OWNER reverts PAID -> SENT, paidAt cleared, REVERTED event", async () => {
    const paidId = await createRawInvoice(orgA.id, clientA.id, { status: "PAID" });

    // MEMBER gets FORBIDDEN.
    setSession(memberA);
    const resMember = await revertPaidAction(orgA.slug, paidId);
    expect(resMember.ok).toBe(false);
    expect(resMember.error).toBe("FORBIDDEN");

    // OWNER reverts.
    setSession(ownerA);
    const resOwner = await revertPaidAction(orgA.slug, paidId);
    expect(resOwner.ok).toBe(true);
    const invoice = await db.invoice.findFirst({ where: { id: paidId } });
    expect(invoice?.status).toBe("SENT");
    expect(invoice?.paidAt).toBeNull();
    expect(invoice?.paymentNote).toBeNull();
    const revertedEvent = await db.invoiceEvent.findFirst({ where: { invoiceId: paidId, type: "REVERTED" } });
    expect(revertedEvent).not.toBeNull();

    // Reverting a non-PAID invoice is refused.
    const resAgain = await revertPaidAction(orgA.slug, paidId);
    expect(resAgain.ok).toBe(false);
    expect(resAgain.error).toBe("STALE_STATUS");
  });

  it("case 11: edit/delete rules still hold for SENT/PAID after lifecycle work", async () => {
    const sentId = await createRawInvoice(orgA.id, clientA.id, { status: "SENT" });
    const paidId = await createRawInvoice(orgA.id, clientA.id, { status: "PAID" });
    const sent1 = await db.invoice.findFirst({ where: { id: sentId } });
    const paid1 = await db.invoice.findFirst({ where: { id: paidId } });
    expect(sent1?.status).toBe("SENT");
    expect(paid1?.status).toBe("PAID");
    setSession(ownerA);

    const updRes = await updateInvoiceAction(orgA.slug, sentId, null, new FormData());
    expect(updRes.ok).toBeFalsy();
    const delRes = await deleteInvoiceAction(orgA.slug, sentId);
    expect(delRes.ok).toBeFalsy();

    const updRes2 = await updateInvoiceAction(orgA.slug, paidId, null, new FormData());
    expect(updRes2.ok).toBeFalsy();
    const delRes2 = await deleteInvoiceAction(orgA.slug, paidId);
    expect(delRes2.ok).toBeFalsy();

    const sent2 = await db.invoice.findFirst({ where: { id: sentId } });
    const paid2 = await db.invoice.findFirst({ where: { id: paidId } });
    expect(sent2?.status).toBe("SENT");
    expect(paid2?.status).toBe("PAID");
  });

  it("case 12: computed OVERDUE appears in overdue filter/tab count; marking paid removes it; PAID never overdue", async () => {
    const past = new Date(Date.UTC(2025, 11, 1)); // before today -> overdue if SENT
    const overdueId = await createRawInvoice(orgA.id, clientA.id, {
      status: "SENT",
      dueDate: past,
    });
    const paidPastId = await createRawInvoice(orgA.id, clientA.id, {
      status: "PAID",
      dueDate: past,
    });
    const futureId = await createRawInvoice(orgA.id, clientA.id, {
      status: "SENT",
      dueDate: new Date(Date.UTC(2030, 0, 1)),
    });

    // Overdue filter count for Org A.
    const overdueList = await getInvoicesForOrg(ctxFor(orgA, ownerA.id, "OWNER"), { status: "overdue" });
    expect(overdueList.invoices.map((i) => i.id)).toContain(overdueId);
    expect(overdueList.invoices.map((i) => i.id)).not.toContain(paidPastId); // PAID never overdue
    expect(overdueList.invoices.map((i) => i.id)).not.toContain(futureId);

    // Marking the overdue invoice paid removes it from overdue.
    await markPaidAction(orgA.slug, overdueId, null, paidForm("2026-02-15"));
    const overdueList2 = await getInvoicesForOrg(ctxFor(orgA, ownerA.id, "OWNER"), { status: "overdue" });
    expect(overdueList2.invoices.map((i) => i.id)).not.toContain(overdueId);
  });

  it("case 13: tenantDb(A).invoiceEvent is org-scoped; create with different orgId throws; events newest first", async () => {
    const invA = await createRawInvoice(orgA.id, clientA.id, { status: "SENT" });
    const invB = await createRawInvoice(orgB.id, clientB.id, { status: "SENT" });

    await createRawEvent(orgA.id, invA, "SENT");
    await createRawEvent(orgA.id, invA, "PAID");
    await createRawEvent(orgB.id, invB, "SENT");

    const eventsA = (await tenantDb(orgA.id).invoiceEvent.findMany({ where: { invoiceId: invA } })) as { orgId: string; invoiceId: string }[];
    expect(eventsA.length).toBeGreaterThanOrEqual(2);
    expect(eventsA.every((e) => e.orgId === orgA.id)).toBe(true);
    expect(eventsA.every((e) => e.invoiceId === invA)).toBe(true);

    // Org B never sees Org A's events.
    const eventsB = (await tenantDb(orgB.id).invoiceEvent.findMany()) as { invoiceId: string }[];
    expect(eventsB.some((e) => e.invoiceId === invA)).toBe(false);

    // Newest first.
    const ordered = (await tenantDb(orgA.id).invoiceEvent.findMany({ where: { invoiceId: invA }, orderBy: { createdAt: "desc" } })) as { createdAt: Date }[];
    const times = ordered.map((e) => e.createdAt.getTime());
    expect(times).toEqual([...times].sort((a, b) => b - a));

    // Create with a different orgId throws (repo forces the scoped orgId).
    await expect(
      tenantDb(orgA.id).invoiceEvent.create({ data: { orgId: orgB.id, invoiceId: invA, type: "SENT", meta: {} } })
    ).rejects.toThrow();
  });

  it("case 14: resend email action: works only for SENT, bumps emailCount, no status change, writes event; fails for DRAFT and PAID", async () => {
    const sentId = await createRawInvoice(orgA.id, clientA.id, { status: "SENT", emailCount: 0 });
    const draftId = await createRawInvoice(orgA.id, clientA.id, { status: "DRAFT" });
    const paidId = await createRawInvoice(orgA.id, clientA.id, { status: "PAID" });
    setSession(ownerA);

    // Resend on SENT -> ok, emailCount 1, status unchanged, EMAIL_SENT event.
    const res = await resendInvoiceEmailAction(orgA.slug, sentId, null, sendForm());
    expect(res.ok).toBe(true);
    const sent = await db.invoice.findFirst({ where: { id: sentId } });
    expect(sent?.status).toBe("SENT");
    expect(sent?.emailCount).toBe(1);
    expect(await db.invoiceEvent.count({ where: { invoiceId: sentId, type: "EMAIL_SENT" } })).toBe(1);

    // Resend on DRAFT -> rejected.
    const resDraft = await resendInvoiceEmailAction(orgA.slug, draftId, null, sendForm());
    expect(resDraft.error).toBe("NOT_SENDABLE");

    // Resend on PAID -> rejected.
    const resPaid = await resendInvoiceEmailAction(orgA.slug, paidId, null, sendForm());
    expect(resPaid.error).toBe("NOT_SENDABLE");
  });

  it("case 15: status tab counts and Outstanding/Overdue are tenant-scoped; per-currency sums exact integers", async () => {
    // Org A invoices.
    const futureDue = new Date(Date.UTC(2027, 0, 15));
    await createRawInvoice(orgA.id, clientA.id, { status: "DRAFT", currency: "GBP", itemUnitAmount: 10000, dueDate: futureDue });
    await createRawInvoice(orgA.id, clientA.id, { status: "SENT", currency: "GBP", itemUnitAmount: 20000, dueDate: futureDue });
    await createRawInvoice(orgA.id, clientA.id, { status: "SENT", currency: "USD", itemUnitAmount: 30000, dueDate: futureDue });
    await createRawInvoice(orgA.id, clientA.id, { status: "PAID", currency: "GBP", itemUnitAmount: 5000, dueDate: futureDue });
    // Org B invoices (must not appear in Org A's counts).
    await createRawInvoice(orgB.id, clientB.id, { status: "SENT", currency: "GBP", itemUnitAmount: 999999, dueDate: futureDue });

    const allA = await getInvoicesForOrg(ctxFor(orgA, ownerA.id, "OWNER"), { status: "all" });
    const draftA = await getInvoicesForOrg(ctxFor(orgA, ownerA.id, "OWNER"), { status: "draft" });
    const sentA = await getInvoicesForOrg(ctxFor(orgA, ownerA.id, "OWNER"), { status: "sent" });
    const paidA = await getInvoicesForOrg(ctxFor(orgA, ownerA.id, "OWNER"), { status: "paid" });
    const overdueA = await getInvoicesForOrg(ctxFor(orgA, ownerA.id, "OWNER"), { status: "overdue" });

    const allB = await getInvoicesForOrg(ctxFor(orgB, ownerB.id, "OWNER"), { status: "all" });

    expect(allA.total).toBe(4);
    expect(draftA.invoices.length).toBe(1);
    expect(sentA.invoices.length).toBe(2);
    expect(paidA.invoices.length).toBe(1);
    expect(overdueA.invoices.length).toBe(0);
    expect(allB.total).toBe(1);

    // Direct DB computation of Outstanding per currency for Org A.
    const sentRows = (await tenantDb(orgA.id).invoice.findMany({
      where: { status: "SENT" },
      select: { currency: true, vatBps: true, items: { select: { quantity: true, unitAmount: true } } },
    })) as { currency: string; vatBps: number; items: { quantity: number; unitAmount: number }[] }[];
    const { calcTotals } = await import("@/lib/money");
    const sums: Record<string, number> = {};
    for (const inv of sentRows) {
      const totals = calcTotals(inv.items, inv.vatBps);
      sums[inv.currency] = (sums[inv.currency] ?? 0) + totals.total;
    }
    expect(sums["GBP"]).toBe(24000); // 20000 + 20% VAT
    expect(sums["USD"]).toBe(36000); // 30000 + 20% VAT
    // No floats: all integer minor units.
    expect(Number.isInteger(sums["GBP"])).toBe(true);
    expect(Number.isInteger(sums["USD"])).toBe(true);

    // Overdue count tenant-scoped: Org A overdue (none, all future) vs a past-due SENT.
    const past = new Date(Date.UTC(2025, 11, 1));
    await createRawInvoice(orgA.id, clientA.id, { status: "SENT", dueDate: past });
    const overdueCountA = await tenantDb(orgA.id).invoice.count({ where: { status: "SENT", dueDate: { lt: new Date() } } });
    const overdueCountB = await tenantDb(orgB.id).invoice.count({ where: { status: "SENT", dueDate: { lt: new Date() } } });
    expect(overdueCountA).toBe(1);
    expect(overdueCountB).toBe(0);
  });
});
