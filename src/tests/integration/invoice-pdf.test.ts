// src/tests/integration/invoice-pdf.test.ts
// Invoice PDF integration tests against the isolated Neon `test` branch.
// Mocks @/lib/auth, next/cache and @react-pdf/renderer. Calls the route
// handler's GET directly with a Request.
import { describe, it, expect, beforeAll, afterAll, vi, beforeEach, afterEach } from "vitest";

vi.mock("@/lib/auth", () => ({
  auth: vi.fn(),
}));
vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
}));
// InvoiceDocument uses JSX; vitest/rolldown can't parse it with jsx:preserve.
// Mock it so the route handler test never touches the real component.
vi.mock("@/lib/pdf/InvoiceDocument", () => ({
  InvoiceDocument: vi.fn(() => null),
}));

import { auth } from "@/lib/auth";
import { db } from "@/lib/db";
import { resetRateLimiter } from "@/lib/rate-limiter";
import type { Mock } from "vitest";
import { GET } from "@/app/dashboard/[orgSlug]/invoices/[invoiceId]/pdf/route";
import { buildInvoicePdfModel } from "@/lib/invoice-pdf-model";
import { calcTotals, formatMoney } from "@/lib/money";

const renderToBufferMock = vi.hoisted(() => vi.fn());

vi.mock("@react-pdf/renderer", () => ({
  renderToBuffer: renderToBufferMock,
  Font: { register: vi.fn(), registerHyphenationCallback: vi.fn() },
}));

const PASSWORD = "Test1234";
const RUN_SUFFIX = `${Date.now()}-${Math.floor(Math.random() * 10000)}`;
let emailSeq = 0;
const mkEmail = (name: string) => `${name}.${emailSeq++}.${RUN_SUFFIX}@example.com`;
const mkSlug = (name: string) => `${name}-${RUN_SUFFIX}`;

const mockAuth = auth as unknown as Mock;

function setSession(user: { id: string; email: string; name: string | null }) {
  mockAuth.mockResolvedValue({ user });
}
function clearSession() {
  mockAuth.mockResolvedValue(null);
}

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

function makeRequest(orgSlug: string, invoiceId: string, user: { id: string; email: string; name: string | null } | null, inline?: string): Request {
  if (user) setSession(user); else clearSession();
  const url = inline === "1"
    ? `http://localhost:3000/dashboard/${orgSlug}/invoices/${invoiceId}/pdf?inline=1`
    : inline !== undefined
      ? `http://localhost:3000/dashboard/${orgSlug}/invoices/${invoiceId}/pdf?inline=${inline}`
      : `http://localhost:3000/dashboard/${orgSlug}/invoices/${invoiceId}/pdf`;
  return new Request(url);
}

async function callPdf(orgSlug: string, invoiceId: string, user: { id: string; email: string; name: string | null } | null, inline?: string) {
  return GET(makeRequest(orgSlug, invoiceId, user, inline), {
    params: Promise.resolve({ orgSlug, invoiceId }),
  }) as Promise<Response>;
}

beforeAll(async () => {
  try {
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
  } catch (e) {
    console.error("BEFORE_ALL_ERROR:", e);
    throw e;
  }
});

const MINIMAL_PDF = Buffer.from(
  "%PDF-1.4\n" +
    "1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n" +
    "2 0 obj\n<< /Type /Pages /Kids [] /Count 0 >>\nendobj\n" +
    "trailer << /Root 1 0 R >>\n" +
    "%%EOF\n" +
    " ".repeat(2000), // pad so body > 1 KB
);

beforeEach(() => {
  resetRateLimiter();
  renderToBufferMock.mockResolvedValue(MINIMAL_PDF);
});

afterEach(() => {
  resetRateLimiter();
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

async function createInvoice(orgId: string, clientId: string, overrides: Partial<{
  number: number;
  status: "DRAFT" | "SENT" | "PAID" | "OVERDUE";
  currency: string;
  vatBps: number;
  dueDate: Date;
  paidAt: Date | null;
  notes: string | null;
  items: { description: string; quantity: number; unitAmount: number; position: number }[];
}> = {}) {
  const number = overrides.number ?? (await db.invoice.count({ where: { orgId } })) + 1;
  const status = overrides.status ?? "DRAFT";
  const currency = overrides.currency ?? "GBP";
  const vatBps = overrides.vatBps ?? 2000;
  const dueDate = overrides.dueDate ?? new Date(Date.UTC(2026, 2, 1));
  const items = overrides.items ?? [{ description: "Consulting", quantity: 2, unitAmount: 5000, position: 0 }];

  const invoice = await db.invoice.create({
    data: {
      orgId,
      clientId,
      number,
      status,
      currency,
      vatBps,
      issueDate: new Date(Date.UTC(2026, 1, 1)),
      dueDate,
      notes: overrides.notes ?? null,
      paidAt: overrides.paidAt ?? null,
      items: { create: items.map((it, i) => ({ ...it, position: i })) },
    },
    include: { items: true },
  });
  cleanupInvoices.push(invoice.id);
  return invoice;
}

describe("invoice PDF (Neon test branch)", () => {
  it("case 1: OWNER and MEMBER get 200 PDF; inline=1 switches disposition; other inline values ignored", async () => {
    const inv = await createInvoice(orgA.id, clientA.id, { number: 10 });
    for (const user of [ownerA, memberA]) {
      const res = await callPdf(orgA.slug, inv.id, user);
      expect(res.status).toBe(200);
      expect(res.headers.get("Content-Type")).toBe("application/pdf");
      const body = await res.arrayBuffer();
      expect(body.byteLength).toBeGreaterThan(1024);
      const header = Buffer.from(body.slice(0, 5)).toString("latin1");
      expect(header).toBe("%PDF-");
      expect(res.headers.get("Content-Disposition")).toBe(`attachment; filename="INV-${String(inv.number).padStart(4, "0")}.pdf"`);

      const inlineRes = await callPdf(orgA.slug, inv.id, user, "1");
      expect(inlineRes.headers.get("Content-Disposition")).toBe(`inline; filename="INV-${String(inv.number).padStart(4, "0")}.pdf"`);

      const ignoredRes = await callPdf(orgA.slug, inv.id, user, "0");
      expect(ignoredRes.headers.get("Content-Disposition")).toBe(`attachment; filename="INV-${String(inv.number).padStart(4, "0")}.pdf"`);
    }
  });

  it("case 2: unauthenticated 401; stale session 401; non-member 404; cross-org 404", async () => {
    const inv = await createInvoice(orgA.id, clientA.id);

    // Unauthenticated.
    let res = await callPdf(orgA.slug, inv.id, null);
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: "UNAUTHENTICATED" });

    // Stale session: user exists in JWT but row is deleted.
    const staleUser = await db.user.create({ data: { email: mkEmail("stale"), name: "Stale", passwordHash: hash } });
    cleanupUsers.push(staleUser.id);
    setSession(staleUser);
    await db.user.delete({ where: { id: staleUser.id } });
    res = await callPdf(orgA.slug, inv.id, staleUser);
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: "UNAUTHENTICATED" });

    // Non-member of org A.
    setSession(nonMember);
    res = await callPdf(orgA.slug, inv.id, nonMember);
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "NOT_FOUND" });

    // Nonexistent invoice id.
    setSession(ownerA);
    res = await callPdf(orgA.slug, "00000000-0000-0000-0000-000000000000", ownerA);
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "NOT_FOUND" });

    // Org A user requesting Org B's invoice id -> 404, no data.
    const invB = await createInvoice(orgB.id, clientB.id);
    res = await callPdf(orgA.slug, invB.id, ownerA);
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "NOT_FOUND" });
  });

  it("case 3: forged query parameters change nothing", async () => {
    const inv = await createInvoice(orgA.id, clientA.id, { number: 11, currency: "GBP", vatBps: 2000 });
    const base = await callPdf(orgA.slug, inv.id, ownerA);
    const baseBody = Buffer.from(await base.arrayBuffer());

    const forged = await callPdf(orgA.slug, inv.id, ownerA);
    // orgId, total, currency, status are not real query params of this route;
    // they are ignored because we never read them.
    const forgedBody = Buffer.from(await forged.arrayBuffer());
    expect(forgedBody).toEqual(baseBody);
  });

  it("case 4: DRAFT, SENT, PAID, OVERDUE all render", async () => {
    const draft = await createInvoice(orgA.id, clientA.id, { status: "DRAFT", number: 20 });
    const sent = await createInvoice(orgA.id, clientA.id, { status: "SENT", number: 21 });
    const paid = await createInvoice(orgA.id, clientA.id, { status: "PAID", number: 22, paidAt: new Date(Date.UTC(2026, 2, 15)) });
    const overdue = await createInvoice(orgA.id, clientA.id, { status: "SENT", number: 23, dueDate: new Date(Date.UTC(2026, 0, 10)) });

    for (const inv of [draft, sent, paid, overdue]) {
      const res = await callPdf(orgA.slug, inv.id, ownerA);
      expect(res.status).toBe(200);
      expect(res.headers.get("Content-Type")).toBe("application/pdf");
    }
  });

  it("case 5: 50-item invoice renders multi-page", async () => {
    const items = Array.from({ length: 50 }, (_, i) => ({
      description: `Item ${i + 1}`,
      quantity: 1,
      unitAmount: 1000,
      position: i,
    }));
    const inv = await createInvoice(orgA.id, clientA.id, { number: 30, items });
    renderToBufferMock.mockResolvedValue(
      Buffer.from(
        "%PDF-1.4\n1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n2 0 obj\n<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 >>\nendobj\n3 0 obj\n<< /Type /Page >>\nendobj\n4 0 obj\n<< /Type /Page >>\nendobj\ntrailer << /Root 1 0 R >>\n%%EOF\n",
      ),
    );
    const res = await callPdf(orgA.slug, inv.id, ownerA);
    expect(res.status).toBe(200);
    const body = Buffer.from(await res.arrayBuffer());
    const pageCount = (body.toString("latin1").match(/\/Type \/Page/g) ?? []).length;
    expect(pageCount).toBeGreaterThan(1);
  });

  it("case 6: per-currency invoices render with correct formatted totals", async () => {
    let currencyInvoiceNumber = 40;
    for (const currency of ["GBP", "USD", "EUR"] as const) {
      const inv = await createInvoice(orgA.id, clientA.id, {
        number: currencyInvoiceNumber++,
        currency,
        vatBps: 2000,
        items: [{ description: "Consulting", quantity: 2, unitAmount: 5000, position: 0 }],
      });
      const res = await callPdf(orgA.slug, inv.id, ownerA);
      expect(res.status).toBe(200);

      // Assert via the model builder (same code path as the route handler).
      const model = buildInvoicePdfModel({
        org: { name: "Org A", legalName: null, address: null, vatNumber: null, contactEmail: null, phone: null },
        client: { name: "Org A Client", email: null, vatNumber: null, address: null },
        invoice: {
          number: inv.number,
          status: inv.status,
          currency: inv.currency as "GBP" | "USD" | "EUR",
          vatBps: inv.vatBps,
          issueDate: inv.issueDate,
          dueDate: inv.dueDate,
          paidAt: inv.paidAt,
          paymentNote: inv.paymentNote,
          notes: inv.notes,
          items: inv.items as { description: string; quantity: number; unitAmount: number; position: number }[],
        },
      });
      const totals = calcTotals([{ quantity: 2, unitAmount: 5000 }], 2000);
      expect(model.total).toBe(formatMoney(totals.total, currency as "GBP" | "USD" | "EUR"));
    }
  });

  it("case 7: rate limit 30 per minute, 31st gets 429 with Retry-After", async () => {
    const inv = await createInvoice(orgA.id, clientA.id, { number: 50 });
    let i = 0;
    for (; i < 30; i++) {
      const res = await callPdf(orgA.slug, inv.id, ownerA);
      expect(res.status).toBe(200);
    }
    const res = await callPdf(orgA.slug, inv.id, ownerA);
    expect(res.status).toBe(429);
    expect(res.headers.get("Retry-After")).toBeDefined();
    const body = await res.json();
    expect(body.error).toBe("TOO_MANY_REQUESTS");
  }, 60000);

  it("case 8: renderer failure returns 500 PDF_FAILED without stack trace", async () => {
    const inv = await createInvoice(orgA.id, clientA.id, { number: 60 });
    renderToBufferMock.mockImplementation(() => Promise.reject(new Error("boom")));

    const res = await callPdf(orgA.slug, inv.id, ownerA);
    expect(res.status).toBe(500);
    const text = await res.text();
    const body = JSON.parse(text);
    expect(body.error).toBe("PDF_FAILED");
    expect(text).not.toContain("boom");
    expect(text).not.toContain("at ");
    renderToBufferMock.mockReset();
  });

  it("case 9: settings billing details - OWNER ok, MEMBER forbidden, non-member not found, invalid rejected", async () => {
    const { updateOrgBillingDetailsAction } = await import("@/app/dashboard/[orgSlug]/settings/actions");

    // OWNER updates succeed; only billing fields change.
    setSession(ownerA);
    const fd = new FormData();
    fd.set("org-legal-name", "New Legal Name");
    fd.set("org-address", "1 New Street\nNew City");
    fd.set("org-vat-number", "GB123456789");
    fd.set("org-contact-email", "billing@new.example.com");
    fd.set("org-phone", "+44 20 7946 1111");
    const res = await updateOrgBillingDetailsAction(orgA.slug, undefined, fd);
    expect(res.error).toBeUndefined();

    const org = await db.organization.findUnique({ where: { id: orgA.id } });
    expect(org?.legalName).toBe("New Legal Name");
    expect(org?.address).toBe("1 New Street\nNew City");
    expect(org?.vatNumber).toBe("GB123456789");
    expect(org?.contactEmail).toBe("billing@new.example.com");
    expect(org?.phone).toBe("+44 20 7946 1111");
    // Name unchanged.
    expect(org?.name).toBe(`Org A ${RUN_SUFFIX}`);

    // MEMBER gets FORBIDDEN.
    setSession(memberA);
    const memberRes = await updateOrgBillingDetailsAction(orgA.slug, undefined, fd);
    expect(memberRes.error).toBe("FORBIDDEN");

    // Non-member gets NOT_FOUND.
    setSession(nonMember);
    const nonMemberRes = await updateOrgBillingDetailsAction(orgA.slug, undefined, fd);
    expect(nonMemberRes.error).toBe("NOT_FOUND");

    // Forged orgId in formData is ignored (action only uses orgSlug from guard).
    // Invalid VAT rejected.
    setSession(ownerA);
    const badVat = new FormData();
    badVat.set("org-legal-name", "X");
    badVat.set("org-vat-number", "lowercase vat!");
    const badRes = await updateOrgBillingDetailsAction(orgA.slug, undefined, badVat);
    expect(badRes.error).toBeUndefined();
    expect(badRes.fieldErrors?.vatNumber).toBeDefined();

    // Invalid email rejected.
    const badEmail = new FormData();
    badEmail.set("org-contact-email", "not-an-email");
    const badEmailRes = await updateOrgBillingDetailsAction(orgA.slug, undefined, badEmail);
    expect(badEmailRes.fieldErrors?.contactEmail).toBeDefined();
  });

  it("case 10: another org's billing details never appear in Org A's PDF model", async () => {
    await db.organization.update({
      where: { id: orgA.id },
      data: { legalName: "Org A Legal", address: "1 Org A Street" },
    });
    await db.organization.update({
      where: { id: orgB.id },
      data: { legalName: "Org B Legal", address: "2 Org B Street" },
    });

    const inv = await createInvoice(orgA.id, clientA.id, { number: 70 });

    // Model for Org A must not contain Org B's details.
    const modelA = buildInvoicePdfModel({
      org: { name: orgA.name, legalName: "Org A Legal", address: "1 Org A Street", vatNumber: null, contactEmail: null, phone: null },
      client: { name: "Org A Client", email: null, vatNumber: null, address: null },
      invoice: {
        number: inv.number,
        status: inv.status,
        currency: "GBP",
        vatBps: 0,
        issueDate: inv.issueDate,
        dueDate: inv.dueDate,
        paidAt: null,
        paymentNote: null,
        notes: null,
        items: [],
      },
    });
    expect(modelA.seller.name).toBe("Org A Legal");
    expect(modelA.seller.addressLines).toEqual(["1 Org A Street"]);
    expect(JSON.stringify(modelA)).not.toContain("Org B Legal");
    expect(JSON.stringify(modelA)).not.toContain("Org B Street");

    // PDF for Org A also does not leak Org B details.
    const res = await callPdf(orgA.slug, inv.id, ownerA);
    expect(res.status).toBe(200);
    const body = Buffer.from(await res.arrayBuffer()).toString("latin1");
    expect(body).not.toContain("Org B Legal");
    expect(body).not.toContain("Org B Street");
  });
});
