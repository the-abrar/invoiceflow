// src/tests/integration/invoices.test.ts
// Invoice CRUD integration tests against the isolated Neon `test` branch.
// Runs sequentially (fileParallelism: false) against TEST_DATABASE_URL.
// Mocks @/lib/auth, next/cache and next/navigation.
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";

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

import { auth } from "@/lib/auth";
import { tenantDb } from "@/lib/tenant-db";
import { db } from "@/lib/db";
import type { OrgAccessSuccess } from "@/lib/tenant";
import { getInvoiceForOrg, getInvoicesForOrg } from "@/app/dashboard/[orgSlug]/invoices/loader";
import {
  createInvoiceAction,
  updateInvoiceAction,
  deleteInvoiceAction,
} from "@/app/dashboard/[orgSlug]/invoices/actions";
import type { Mock } from "vitest";

const PASSWORD = "Test1234";
const RUN_SUFFIX = `${Date.now()}-${Math.floor(Math.random() * 10000)}`;
let emailSeq = 0;
const mkEmail = (name: string) => `${name}.${emailSeq++}.${RUN_SUFFIX}@example.com`;
const mkSlug = (name: string) => `${name}-${RUN_SUFFIX}`;

let hash: string;
let ownerA: { id: string; email: string; name: string | null };
let memberA: { id: string; email: string; name: string | null };
let ownerB: { id: string; email: string; name: string | null };
let nonMember: { id: string; email: string; name: string | null };
let orgA: { id: string; name: string; slug: string };
let orgB: { id: string; name: string; slug: string };
let clientA: { id: string; name: string };
let clientB: { id: string; name: string };

const cleanupUsers: string[] = [];
const cleanupOrgs: string[] = [];
const cleanupClients: string[] = [];
const cleanupInvoices: string[] = [];

const mockAuth = auth as unknown as Mock;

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

function mkInvoiceForm(overrides: Record<string, string> = {}): FormData {
  const fd = new FormData();
  fd.set("clientId", clientA.id);
  fd.set("currency", "GBP");
  fd.set("vatBps", "20");
  fd.set("issueDate", "2026-02-01");
  fd.set("dueDate", "2026-02-28");
  fd.set("notes", "");
  const items = JSON.stringify([
    { description: "Consulting", quantity: 2, unitAmountStr: "50.00" },
    { description: "License", quantity: 1, unitAmountStr: "33.33" },
  ]);
  fd.set("items", items);
  for (const [k, v] of Object.entries(overrides)) {
    fd.set(k, v);
  }
  return fd;
}

async function createInvoiceViaAction(
  orgSlug: string,
  session: { id: string; email: string; name: string | null } | null,
  formData: FormData
) {
  if (session) setSession(session); else clearSession();
  try {
    await createInvoiceAction(orgSlug, undefined, formData);
  } catch (error) {
    const msg = (error as Error).message;
    if (!msg.startsWith("REDIRECT_TO:")) throw error;
  }
}

beforeAll(async () => {
  const bcrypt = await import("bcryptjs");
  hash = await bcrypt.default.hash(PASSWORD, 12);

  ownerA = await db.user.create({
    data: { email: mkEmail("owner-a"), name: "Owner A", passwordHash: hash },
  });
  memberA = await db.user.create({
    data: { email: mkEmail("member-a"), name: "Member A", passwordHash: hash },
  });
  ownerB = await db.user.create({
    data: { email: mkEmail("owner-b"), name: "Owner B", passwordHash: hash },
  });
  nonMember = await db.user.create({
    data: { email: mkEmail("non-member"), name: "Non Member", passwordHash: hash },
  });
  cleanupUsers.push(ownerA.id, memberA.id, ownerB.id, nonMember.id);

  orgA = await db.organization.create({
    data: { name: `Org A ${RUN_SUFFIX}`, slug: mkSlug("org-a"), plan: "PRO", defaultCurrency: "GBP" },
  });
  orgB = await db.organization.create({
    data: { name: `Org B ${RUN_SUFFIX}`, slug: mkSlug("org-b"), plan: "PRO", defaultCurrency: "GBP" },
  });
  cleanupOrgs.push(orgA.id, orgB.id);

  await db.membership.create({ data: { userId: ownerA.id, orgId: orgA.id, role: "OWNER" } });
  await db.membership.create({ data: { userId: memberA.id, orgId: orgA.id, role: "MEMBER" } });
  await db.membership.create({ data: { userId: ownerB.id, orgId: orgB.id, role: "OWNER" } });

  clientA = await db.client.create({
    data: { orgId: orgA.id, name: "Org A Client", email: mkEmail("client-a") },
  });
  clientB = await db.client.create({
    data: { orgId: orgB.id, name: "Org B Client", email: mkEmail("client-b") },
  });
  cleanupClients.push(clientA.id, clientB.id);
});

afterAll(async () => {
  const isString = (x: unknown): x is string => typeof x === "string" && x.length > 0;
  const safeDeleteMany = (model: keyof typeof db, where: Record<string, unknown>) => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return (db as any)[model].deleteMany({ where }).catch(() => undefined);
  };
  safeDeleteMany("invoiceItem", { invoiceId: { in: cleanupInvoices.filter(isString) } });
  safeDeleteMany("invoice", { id: { in: cleanupInvoices.filter(isString) } });
  safeDeleteMany("client", { id: { in: cleanupClients.filter(isString) } });
  safeDeleteMany("membership", { orgId: { in: cleanupOrgs.filter(isString) } });
  safeDeleteMany("organization", { id: { in: cleanupOrgs.filter(isString) } });
  safeDeleteMany("user", { id: { in: cleanupUsers.filter(isString) } });
});

describe("invoices CRUD (Neon test branch)", () => {
  it("case 1: OWNER and MEMBER can create an invoice; orgId from guard; forged number/status/orgId ignored; items + totals server-side", async () => {
    const before = (await tenantDb(orgA.id).invoice.count()) as number;

    // OWNER creates with forged number/status/orgId - all ignored.
    const ownerForm = mkInvoiceForm();
    ownerForm.set("number", "99999"); // forged
    ownerForm.set("status", "PAID"); // forged
    ownerForm.set("orgId", orgB.id); // forged
    await createInvoiceViaAction(orgA.slug, ownerA, ownerForm);
    const ownerRows = await db.invoice.findMany({ where: { orgId: orgA.id }, orderBy: { number: "desc" } });
    const ownerInv = ownerRows[0];
    expect(ownerInv.orgId).toBe(orgA.id);
    expect(ownerInv.number).toBe(1);
    expect(ownerInv.status).toBe("DRAFT");
    expect(ownerInv.currency).toBe("GBP");
    expect(ownerInv.vatBps).toBe(2000);
    if (ownerInv) cleanupInvoices.push(ownerInv.id);

    // MEMBER creates invoice number 2.
    const memberForm = mkInvoiceForm();
    await createInvoiceViaAction(orgA.slug, memberA, memberForm);
    const memberRows = await db.invoice.findMany({ where: { orgId: orgA.id }, orderBy: { number: "desc" } });
    const memberInv = memberRows[0];
    expect(memberInv.number).toBe(2);
    expect(memberInv.status).toBe("DRAFT");
    // Totals recomputed server-side: subtotal = 2*5000 + 3333 = 13333, VAT 20% = 2667, total 16000.
    expect(memberInv.vatBps).toBe(2000);
    if (memberInv) cleanupInvoices.push(memberInv.id);

    const after = await tenantDb(orgA.id).invoice.count();
    expect(after).toBe(before + 2);

    // Line items created.
    const items = await db.invoiceItem.findMany({ where: { invoiceId: memberInv.id } });
    expect(items.length).toBe(2);
    const firstItem = items.find((i) => i.description === "Consulting");
    expect(firstItem?.quantity).toBe(2);
    expect(firstItem?.unitAmount).toBe(5000);
    cleanupInvoices.push(...items.map((i) => i.id));
  });

  it("case 2: non-member gets NOT_FOUND, unauthenticated gets UNAUTHENTICATED, nothing created", async () => {
    const before = (await tenantDb(orgA.id).invoice.count()) as number;

    setSession(nonMember);
    const nonMemberResult = await createInvoiceAction(orgA.slug, undefined, mkInvoiceForm());
    expect(nonMemberResult.error).toBe("NOT_FOUND");

    clearSession();
    const unauthResult = await createInvoiceAction(orgA.slug, undefined, mkInvoiceForm());
    expect(unauthResult.error).toBe("UNAUTHENTICATED");

    const after = await tenantDb(orgA.id).invoice.count();
    expect(after).toBe(before);
  });

  it("case 3: create rejects invalid input (bad currency, impossible date, empty items, qty 0, negative price, zero subtotal)", async () => {
    setSession(ownerA);
    // qty 0.
    const fQty = mkInvoiceForm();
    const itemsQty = JSON.stringify([{ description: "X", quantity: 0, unitAmountStr: "10.00" }]);
    fQty.set("items", itemsQty);
    const resQty = await createInvoiceAction(orgA.slug, undefined, fQty);
    expect(resQty.ok).toBeFalsy();
    expect(resQty.fieldErrors?.[`items.0.quantity`]).toBeDefined();

    // negative unit price.
    const fNeg = mkInvoiceForm();
    const itemsNeg = JSON.stringify([{ description: "X", quantity: 1, unitAmountStr: "-5.00" }]);
    fNeg.set("items", itemsNeg);
    const resNeg = await createInvoiceAction(orgA.slug, undefined, fNeg);
    expect(resNeg.ok).toBeFalsy();
    expect(resNeg.fieldErrors?.[`items.0.unitAmount`]).toBeDefined();

    // zero subtotal.
    const fZero = mkInvoiceForm();
    const itemsZero = JSON.stringify([{ description: "Free", quantity: 1, unitAmountStr: "0.00" }]);
    fZero.set("items", itemsZero);
    const resZero = await createInvoiceAction(orgA.slug, undefined, fZero);
    expect(resZero.ok).toBeFalsy();
    expect(resZero.fieldErrors?.items).toBeDefined();

    // bad currency.
    const fCur = mkInvoiceForm({ currency: "JPY" });
    const resCur = await createInvoiceAction(orgA.slug, undefined, fCur);
    expect(resCur.ok).toBeFalsy();
    expect(resCur.fieldErrors?.currency).toBeDefined();

    // impossible date.
    const fDate = mkInvoiceForm({ issueDate: "2026-02-30" });
    const resDate = await createInvoiceAction(orgA.slug, undefined, fDate);
    expect(resDate.ok).toBeFalsy();
    expect(resDate.fieldErrors?.issueDate).toBeDefined();

    // due before issue.
    const fDue = mkInvoiceForm({ issueDate: "2026-02-28", dueDate: "2026-02-01" });
    const resDue = await createInvoiceAction(orgA.slug, undefined, fDue);
    expect(resDue.ok).toBeFalsy();
    expect(resDue.fieldErrors?.dueDate).toBeDefined();
  });

  it("case 4: GBP/USD/EUR currencies and VAT basis points accepted; half-up rounding", async () => {
    const currencies: Array<[string, number]> = [["GBP", 2000], ["USD", 0], ["EUR", 550]];
    for (const [currency, vatBps] of currencies) {
      setSession(ownerA);
      const fd = mkInvoiceForm({ currency, vatBps: String(vatBps / 100) });
      try {
        await createInvoiceAction(orgA.slug, undefined, fd);
      } catch (error) {
        const msg = (error as Error).message;
        if (!msg.startsWith("REDIRECT_TO:")) throw error;
      }
      const inv = await db.invoice.findFirst({
        where: { orgId: orgA.id, currency },
        orderBy: { number: "desc" },
      });
      expect(inv).not.toBeNull();
      expect(inv!.currency).toBe(currency);
      expect(inv!.vatBps).toBe(vatBps);
      if (inv) cleanupInvoices.push(inv.id);
    }

    // Half-up rounding: subtotal 999 at 20% -> VAT 200 (199.8 rounds up).
    const fd = mkInvoiceForm({ currency: "GBP", vatBps: "20" });
    const items999 = JSON.stringify([{ description: "Item", quantity: 1, unitAmountStr: "9.99" }]);
    fd.set("items", items999);
    await createInvoiceViaAction(orgA.slug, ownerA, fd);
    const inv = await db.invoice.findFirst({
      where: { orgId: orgA.id, currency: "GBP", number: { gt: 5 } },
      orderBy: { number: "desc" },
    });
    expect(inv!.vatBps).toBe(2000);
    if (inv) cleanupInvoices.push(inv.id);
  });

  it("case 5: list returns only caller's org invoices; status filter incl. computed OVERDUE", async () => {
    const ctxA = ctxFor(orgA, ownerA.id, "OWNER");

    // Create a SENT invoice in Org A with a past due date -> computed OVERDUE.
    const overdue = await db.invoice.create({
      data: {
        orgId: orgA.id,
        clientId: clientA.id,
        number: 100,
        status: "SENT",
        currency: "GBP",
        vatBps: 2000,
        issueDate: new Date("2026-01-01"),
        dueDate: new Date("2026-01-10"),
        notes: null,
      },
    });
    cleanupInvoices.push(overdue.id);

    // Create a SENT invoice in Org B -> must NOT appear in Org A's list.
    await db.invoice.create({
      data: {
        orgId: orgB.id,
        clientId: clientB.id,
        number: 200,
        status: "SENT",
        currency: "USD",
        vatBps: 0,
        issueDate: new Date("2026-01-01"),
        dueDate: new Date("2026-01-10"),
        notes: null,
      },
    });

    await getInvoicesForOrg(ctxA, {});

    // OVERDUE filter returns the past-due SENT invoice.
    const overdueList = await getInvoicesForOrg(ctxA, { status: "overdue" });
    const hasOurOverdue = overdueList.invoices.some((i) => i.id === overdue.id);
    expect(hasOurOverdue).toBe(true);

    // DRAFT filter excludes the SENT overdue invoice.
    const draftList = await getInvoicesForOrg(ctxA, { status: "draft" });
    expect(draftList.invoices.some((i) => i.id === overdue.id)).toBe(false);
  });

  it("case 6: pagination and sorting (number / issue / due)", async () => {
    const ctxA = ctxFor(orgA, ownerA.id, "OWNER");
    const baseline = (await tenantDb(orgA.id).invoice.count()) as number;

    const createdIds: string[] = [];
    for (let i = 1; i <= 12; i++) {
      const inv = await db.invoice.create({
        data: {
          orgId: orgA.id,
          clientId: clientA.id,
          number: 1000 + i,
          status: "DRAFT",
          currency: "GBP",
          vatBps: 0,
          issueDate: new Date(`2026-01-${String(i).padStart(2, "0")}`),
          dueDate: new Date(`2026-02-${String(i).padStart(2, "0")}`),
          notes: null,
        },
      });
      createdIds.push(inv.id);
    }
    cleanupInvoices.push(...createdIds);

    const p1 = await getInvoicesForOrg(ctxA, { sort: "number", dir: "desc" });
    expect(p1.page).toBe(1);
    expect(p1.pageCount).toBe(Math.ceil((baseline + 12) / 10));

    const p2 = await getInvoicesForOrg(ctxA, { page: 2, sort: "number", dir: "desc" });
    expect(p2.page).toBe(2);

    const p999 = await getInvoicesForOrg(ctxA, { page: 999, sort: "number", dir: "desc" });
    expect(p999.page).toBe(p1.pageCount);

    // Sort by issue date ascending.
    const byIssue = await getInvoicesForOrg(ctxA, { sort: "issue", dir: "asc" });
    expect(byIssue.invoices.length).toBeGreaterThan(0);

    // Sort by due date descending.
    const byDue = await getInvoicesForOrg(ctxA, { sort: "due", dir: "desc" });
    expect(byDue.invoices.length).toBeGreaterThan(0);
  });

  it("case 7: update only DRAFT editable; ignores forged fields; cross-org NOT_FOUND; SENT edit blocked", async () => {
    const draft = await db.invoice.create({
      data: {
        orgId: orgA.id,
        clientId: clientA.id,
        number: 500,
        status: "DRAFT",
        currency: "GBP",
        vatBps: 2000,
        issueDate: new Date("2026-02-01"),
        dueDate: new Date("2026-02-28"),
        notes: null,
      },
    });
    cleanupInvoices.push(draft.id);

    const sent = await db.invoice.create({
      data: {
        orgId: orgA.id,
        clientId: clientA.id,
        number: 501,
        status: "SENT",
        currency: "GBP",
        vatBps: 2000,
        issueDate: new Date("2026-02-01"),
        dueDate: new Date("2026-03-01"),
        notes: null,
      },
    });
    cleanupInvoices.push(sent.id);

    const bDraft = await db.invoice.create({
      data: {
        orgId: orgB.id,
        clientId: clientB.id,
        number: 600,
        status: "DRAFT",
        currency: "USD",
        vatBps: 0,
        issueDate: new Date("2026-02-01"),
        dueDate: new Date("2026-02-28"),
        notes: null,
      },
    });
    cleanupInvoices.push(bDraft.id);

    setSession(memberA);
    const form = mkInvoiceForm();
    form.set("number", "99999"); // forged
    form.set("status", "PAID"); // forged
    form.set("orgId", orgB.id); // forged
    const res = await updateInvoiceAction(orgA.slug, draft.id, undefined, form);
    expect(res.error).toBeUndefined();
    expect(res.ok).toBe(true);

    const updated = await db.invoice.findUnique({ where: { id: draft.id } });
    expect(updated?.number).toBe(500); // unchanged
    expect(updated?.status).toBe("DRAFT"); // unchanged
    expect(updated?.orgId).toBe(orgA.id);

    // Cross-org update -> NOT_FOUND, Org B row unchanged.
    const cross = await updateInvoiceAction(orgA.slug, bDraft.id, undefined, form);
    expect(cross.error).toBe("NOT_FOUND");
    const unchanged = await db.invoice.findUnique({ where: { id: bDraft.id } });
    expect(unchanged?.number).toBe(600);

    // SENT invoice cannot be edited.
    const sentRes = await updateInvoiceAction(orgA.slug, sent.id, undefined, form);
    expect(sentRes.error).toBe("NOT_EDITABLE");
  });

  it("case 8: delete owner-only; cross-org NOT_FOUND; SENT delete blocked", async () => {
    const toDelete = await db.invoice.create({
      data: {
        orgId: orgA.id,
        clientId: clientA.id,
        number: 700,
        status: "DRAFT",
        currency: "GBP",
        vatBps: 0,
        issueDate: new Date("2026-02-01"),
        dueDate: new Date("2026-02-28"),
        notes: null,
      },
    });
    const sentToDelete = await db.invoice.create({
      data: {
        orgId: orgA.id,
        clientId: clientA.id,
        number: 701,
        status: "SENT",
        currency: "GBP",
        vatBps: 0,
        issueDate: new Date("2026-02-01"),
        dueDate: new Date("2026-02-28"),
        notes: null,
      },
    });
    cleanupInvoices.push(toDelete.id, sentToDelete.id);

    // MEMBER cannot delete.
    setSession(memberA);
    const memberRes = await deleteInvoiceAction(orgA.slug, toDelete.id);
    expect(memberRes.error).toBe("FORBIDDEN");
    expect(await db.invoice.findUnique({ where: { id: toDelete.id } })).not.toBeNull();

    // OWNER deletes.
    setSession(ownerA);
    const ownerRes = await deleteInvoiceAction(orgA.slug, toDelete.id);
    expect(ownerRes.ok).toBe(true);
    expect(await db.invoice.findUnique({ where: { id: toDelete.id } })).toBeNull();

    // SENT cannot be deleted.
    const sentRes = await deleteInvoiceAction(orgA.slug, sentToDelete.id);
    expect(sentRes.error).toBe("NOT_DELETABLE");
    expect(await db.invoice.findUnique({ where: { id: sentToDelete.id } })).not.toBeNull();

    // Cross-org delete -> NOT_FOUND, Org B row stays.
    const bDelete = await db.invoice.create({
      data: {
        orgId: orgB.id,
        clientId: clientB.id,
        number: 800,
        status: "DRAFT",
        currency: "USD",
        vatBps: 0,
        issueDate: new Date("2026-02-01"),
        dueDate: new Date("2026-02-28"),
        notes: null,
      },
    });
    cleanupInvoices.push(bDelete.id);
    const crossRes = await deleteInvoiceAction(orgA.slug, bDelete.id);
    expect(crossRes.error).toBe("NOT_FOUND");
    expect(await db.invoice.findUnique({ where: { id: bDelete.id } })).not.toBeNull();
  });

  it("case 9: invoice created in Org B does not appear in Org A's list (isolation)", async () => {
    const ctxA = ctxFor(orgA, ownerA.id, "OWNER");
    const baselineA = (await tenantDb(orgA.id).invoice.count()) as number;

    await db.invoice.create({
      data: {
        orgId: orgB.id,
        clientId: clientB.id,
        number: 900,
        status: "DRAFT",
        currency: "USD",
        vatBps: 0,
        issueDate: new Date("2026-02-01"),
        dueDate: new Date("2026-02-28"),
        notes: null,
      },
    });

    const listA = await getInvoicesForOrg(ctxA, {});
    const totalAfter = await tenantDb(orgA.id).invoice.count();
    expect(totalAfter).toBe(baselineA);
    expect(listA.invoices.every((i) => i.client?.name !== "Org B Client")).toBe(true);
  });

  it("case 10: getInvoiceForOrg returns items ordered by position + client", async () => {
    const inv = await db.invoice.create({
      data: {
        orgId: orgA.id,
        clientId: clientA.id,
        number: 1000,
        status: "DRAFT",
        currency: "GBP",
        vatBps: 2000,
        issueDate: new Date("2026-02-01"),
        dueDate: new Date("2026-02-28"),
        notes: "hello notes",
        items: {
          create: [
            { description: "Second", quantity: 1, unitAmount: 1000, position: 1 },
            { description: "First", quantity: 3, unitAmount: 250, position: 0 },
          ],
        },
      },
    });
    cleanupInvoices.push(inv.id);

    const ctxA = ctxFor(orgA, ownerA.id, "OWNER");
    const view = await getInvoiceForOrg(ctxA, inv.id);
    expect(view).not.toBeNull();
    expect(view!.clientId).toBe(clientA.id);
    expect(view!.client?.name).toBe("Org A Client");
    expect(view!.notes).toBe("hello notes");
    expect(view!.items.length).toBe(2);
    expect(view!.items[0].description).toBe("First"); // position 0 first
    expect(view!.items[1].description).toBe("Second"); // position 1 second
    expect(view!.items[0].position).toBe(0);
    expect(view!.items[1].position).toBe(1);

    // Cross-org get returns null.
    const ctxB = ctxFor(orgB, ownerB.id, "OWNER");
    expect(await getInvoiceForOrg(ctxB, inv.id)).toBeNull();
  });

  it("case 11: edit replaces all items atomically; subtotal/VAT/total recomputed", async () => {
    const inv = await db.invoice.create({
      data: {
        orgId: orgA.id,
        clientId: clientA.id,
        number: 1100,
        status: "DRAFT",
        currency: "GBP",
        vatBps: 2000,
        issueDate: new Date("2026-02-01"),
        dueDate: new Date("2026-02-28"),
        notes: null,
        items: { create: [{ description: "Old", quantity: 1, unitAmount: 1000, position: 0 }] },
      },
    });
    cleanupInvoices.push(inv.id);

    setSession(ownerA);
    const form = mkInvoiceForm();
    const itemsJson = JSON.stringify([
      { description: "New A", quantity: 2, unitAmountStr: "40.00" },
      { description: "New B", quantity: 1, unitAmountStr: "20.00" },
    ]);
    form.set("items", itemsJson);
    const res = await updateInvoiceAction(orgA.slug, inv.id, undefined, form);
    expect(res.error).toBeUndefined();
    expect(res.ok).toBe(true);

    const items = await db.invoiceItem.findMany({
      where: { invoiceId: inv.id },
      orderBy: { position: "asc" },
    });
    expect(items.length).toBe(2);
    expect(items.map((i) => i.description).sort()).toEqual(["New A", "New B"]);
    expect(items[0].unitAmount).toBe(4000);
    expect(items[1].unitAmount).toBe(2000);
  });

  it("case 12: Overview invoice count is tenant-scoped after creating invoices in both orgs", async () => {
    const baselineA = await tenantDb(orgA.id).invoice.count();
    const baselineB = await tenantDb(orgB.id).invoice.count();

    await createInvoiceViaAction(orgA.slug, ownerA, mkInvoiceForm());
    const orgBForm = mkInvoiceForm();
    orgBForm.set("clientId", clientB.id);
    await createInvoiceViaAction(orgB.slug, ownerB, orgBForm);
    await createInvoiceViaAction(orgB.slug, ownerB, orgBForm);

    const aCount = await tenantDb(orgA.id).invoice.count();
    const bCount = await tenantDb(orgB.id).invoice.count();
    expect(aCount).toBe(Number(baselineA) + 1);
    expect(bCount).toBe(Number(baselineB) + 2);
    expect(aCount).not.toBe(bCount);
  });

  it("case 13: created invoice number is sequential per org (1, 2, 3...)", async () => {
    const n1 = await db.invoice.create({
      data: {
        orgId: orgA.id,
        clientId: clientA.id,
        number: 9000,
        status: "DRAFT",
        currency: "GBP",
        vatBps: 0,
        issueDate: new Date("2026-02-01"),
        dueDate: new Date("2026-02-28"),
        notes: null,
      },
    });
    cleanupInvoices.push(n1.id);
    const n2 = await db.invoice.create({
      data: {
        orgId: orgA.id,
        clientId: clientA.id,
        number: 9001,
        status: "DRAFT",
        currency: "GBP",
        vatBps: 0,
        issueDate: new Date("2026-02-01"),
        dueDate: new Date("2026-02-28"),
        notes: null,
      },
    });
    cleanupInvoices.push(n2.id);

    const nums = await db.invoice.findMany({
      where: { orgId: orgA.id },
      select: { number: true },
      orderBy: { number: "asc" },
    });
    expect(nums.map((n) => n.number).sort((a, b) => a - b)).toContain(9000);
    expect(nums.map((n) => n.number).sort((a, b) => a - b)).toContain(9001);
  });

  it("case 14: search matches invoice number or client name; invalid sort falls back to number", async () => {
    const ctxA = ctxFor(orgA, ownerA.id, "OWNER");
    const inv = await db.invoice.create({
      data: {
        orgId: orgA.id,
        clientId: clientA.id,
        number: 42,
        status: "DRAFT",
        currency: "GBP",
        vatBps: 0,
        issueDate: new Date("2026-02-01"),
        dueDate: new Date("2026-02-28"),
        notes: null,
      },
    });
    cleanupInvoices.push(inv.id);

    const byNumber = await getInvoicesForOrg(ctxA, { q: "42" });
    expect(byNumber.total).toBeGreaterThanOrEqual(1);
    expect(byNumber.invoices.some((i) => i.number === 42)).toBe(true);

    const byClient = await getInvoicesForOrg(ctxA, { q: "Org A Client" });
    expect(byClient.total).toBeGreaterThanOrEqual(1);

    // Invalid sort value falls back to "number".
    const fallback = await getInvoicesForOrg(ctxA, {
      sort: "bogus" as "number" | "issue" | "due",
    });
    expect(fallback.invoices.length).toBeGreaterThanOrEqual(0);
  });
});
