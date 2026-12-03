// src/tests/integration/clients.test.ts
// Client CRUD integration tests against the isolated Neon `test` branch.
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
import { getClientForOrg, getClientsForOrg } from "@/app/dashboard/[orgSlug]/clients/loader";
import {
  createClientAction,
  updateClientAction,
  deleteClientAction,
} from "@/app/dashboard/[orgSlug]/clients/actions";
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

async function createClientViaAction(orgSlug: string, session: { id: string; email: string; name: string | null } | null, formData: FormData) {
  if (session) setSession(session); else clearSession();
  try {
    await createClientAction(orgSlug, undefined, formData);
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
    data: { name: `Org A ${RUN_SUFFIX}`, slug: mkSlug("org-a"), plan: "FREE", defaultCurrency: "GBP" },
  });
  orgB = await db.organization.create({
    data: { name: `Org B ${RUN_SUFFIX}`, slug: mkSlug("org-b"), plan: "FREE", defaultCurrency: "GBP" },
  });
  cleanupOrgs.push(orgA.id, orgB.id);

  await db.membership.create({ data: { userId: ownerA.id, orgId: orgA.id, role: "OWNER" } });
  await db.membership.create({ data: { userId: memberA.id, orgId: orgA.id, role: "MEMBER" } });
  await db.membership.create({ data: { userId: ownerB.id, orgId: orgB.id, role: "OWNER" } });
  // nonMember has no memberships.
});

afterAll(async () => {
  const isString = (x: unknown): x is string => typeof x === "string" && x.length > 0;
  const safeDeleteMany = (model: keyof typeof db, where: Record<string, unknown>) => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return (db as any)[model].deleteMany({ where }).catch(() => undefined);
  };
  safeDeleteMany("invoice", { id: { in: cleanupInvoices.filter(isString) } });
  safeDeleteMany("client", { id: { in: cleanupClients.filter(isString) } });
  safeDeleteMany("membership", { orgId: { in: cleanupOrgs.filter(isString) } });
  safeDeleteMany("organization", { id: { in: cleanupOrgs.filter(isString) } });
  safeDeleteMany("user", { id: { in: cleanupUsers.filter(isString) } });
});

describe("clients CRUD (Neon test branch)", () => {
  it("case 1: OWNER and MEMBER can create a client; row has the guard's orgId; a forged orgId field is ignored", async () => {
    const ownerEmail = mkEmail("owner-client");
    const ownerForm = new FormData();
    ownerForm.append("name", "Owner Client");
    ownerForm.append("email", ownerEmail);
    ownerForm.append("orgId", orgB.id); // forged: must be ignored
    await createClientViaAction(orgA.slug, ownerA, ownerForm);
    const ownerRow = await db.client.findFirst({ where: { email: ownerEmail } });
    expect(ownerRow?.orgId).toBe(orgA.id);
    if (ownerRow) cleanupClients.push(ownerRow.id);

    const memberEmail = mkEmail("member-client");
    const memberForm = new FormData();
    memberForm.append("name", "Member Client");
    memberForm.append("email", memberEmail);
    await createClientViaAction(orgA.slug, memberA, memberForm);
    const memberRow = await db.client.findFirst({ where: { email: memberEmail } });
    expect(memberRow?.orgId).toBe(orgA.id);
    if (memberRow) cleanupClients.push(memberRow.id);
  });

  it("case 2: non-member gets NOT_FOUND, unauthenticated gets UNAUTHENTICATED, nothing is created", async () => {
    const before = await tenantDb(orgA.id).client.count();

    setSession(nonMember);
    const nonMemberResult = await createClientAction(orgA.slug, undefined, new FormData());
    expect(nonMemberResult.error).toBe("NOT_FOUND");

    clearSession();
    const unauthResult = await createClientAction(orgA.slug, undefined, new FormData());
    expect(unauthResult.error).toBe("UNAUTHENTICATED");

    const after = await tenantDb(orgA.id).client.count();
    expect(after).toBe(before);
  });

  it("case 3: list/search returns only the caller's org clients", async () => {
    const ctxA = ctxFor(orgA, ownerA.id, "OWNER");
    const baselineA = (await tenantDb(orgA.id).client.count()) as number;

    const a1 = await db.client.create({ data: { orgId: orgA.id, name: "Org A Client 1", email: mkEmail("a-client-1") } });
    const a2 = await db.client.create({ data: { orgId: orgA.id, name: "Org A Client 2", email: mkEmail("a-client-2") } });
    const b1 = await db.client.create({ data: { orgId: orgB.id, name: "Org B Client 1", email: mkEmail("b-client-1") } });
    cleanupClients.push(a1.id, a2.id, b1.id);

    const allA = await getClientsForOrg(ctxA, {});
    expect(allA.total).toBe(baselineA + 2);
    expect(allA.clients.map((c) => c.name).sort()).toContain("Org A Client 1");
    expect(allA.clients.map((c) => c.name).sort()).toContain("Org A Client 2");

    // A name that only exists in Org B returns 0 through Org A's tenantDb.
    const searchB = await getClientsForOrg(ctxA, { q: "Org B Client" });
    expect(searchB.total).toBe(0);
    expect(searchB.clients.length).toBe(0);
  });

  it("case 4: search is case-insensitive and matches name or email; pagination math (page 2, clamp page 999)", async () => {
    const ctxA = ctxFor(orgA, ownerA.id, "OWNER");
    const baselineA = (await tenantDb(orgA.id).client.count()) as number;

    const created: string[] = [];
    for (let i = 1; i <= 25; i++) {
      const c = await db.client.create({
        data: { orgId: orgA.id, name: `Org A Client ${i}`, email: mkEmail(`a-client-${i}`) },
      });
      created.push(c.id);
    }
    cleanupClients.push(...created);

    const p1 = await getClientsForOrg(ctxA, { page: 1 });
    expect(p1.clients.length).toBe(10);
    expect(p1.total).toBe(baselineA + 25);
    expect(p1.pageCount).toBe(Math.ceil((baselineA + 25) / 10));
    expect(p1.page).toBe(1);

    const p2 = await getClientsForOrg(ctxA, { page: 2 });
    expect(p2.clients.length).toBe(10);
    expect(p2.page).toBe(2);

    const p3 = await getClientsForOrg(ctxA, { page: 3 });
    expect(p3.clients.length).toBe(p1.total - 20);
    expect(p3.page).toBe(3);

    // Clamp page 999 to the last page.
    const p999 = await getClientsForOrg(ctxA, { page: 999 });
    expect(p999.page).toBe(3);
    expect(p999.clients.length).toBe(p1.total - 20);

    // Case-insensitive name search: matches only client 25 (not client 2, 12, etc.).
    const byName = await getClientsForOrg(ctxA, { q: "org a client 25" });
    expect(byName.total).toBe(1);
    expect(byName.clients[0]?.name).toBe("Org A Client 25");

    // Email search (case-insensitive).
    const first = await db.client.findUnique({ where: { id: created[0] } });
    const byEmail = await getClientsForOrg(ctxA, { q: (first!.email ?? "").toUpperCase() });
    expect(byEmail.total).toBe(1);
  });

  it("case 5: update ignores forged id/orgId; cross-org update is NOT_FOUND and Org B's row is unchanged", async () => {
    const aClient = await db.client.create({ data: { orgId: orgA.id, name: "Old A", email: mkEmail("old-a") } });
    const bClient = await db.client.create({ data: { orgId: orgB.id, name: "Old B", email: mkEmail("old-b") } });
    cleanupClients.push(aClient.id, bClient.id);

    setSession(memberA);
    const form = new FormData();
    form.append("name", "Updated A");
    form.append("email", mkEmail("updated-a"));
    form.append("id", bClient.id); // forged: ignored
    form.append("orgId", orgB.id); // forged: ignored
    const res = await updateClientAction(orgA.slug, aClient.id, undefined, form);
    expect(res.error).toBeUndefined();
    expect(res.ok).toBe(true);

    const updated = await db.client.findUnique({ where: { id: aClient.id } });
    expect(updated?.name).toBe("Updated A");
    expect(updated?.orgId).toBe(orgA.id);

    // The forged bClient.id was not updated.
    const stillB = await db.client.findUnique({ where: { id: bClient.id } });
    expect(stillB?.name).toBe("Old B");

    // Org A member updating Org B's client -> NOT_FOUND, Org B row unchanged.
    const cross = await updateClientAction(orgA.slug, bClient.id, undefined, form);
    expect(cross.error).toBe("NOT_FOUND");
    const unchanged = await db.client.findUnique({ where: { id: bClient.id } });
    expect(unchanged?.name).toBe("Old B");
  });

  it("case 6: delete is owner-only; cross-org delete is NOT_FOUND", async () => {
    const aClient = await db.client.create({ data: { orgId: orgA.id, name: "Delete A", email: mkEmail("del-a") } });
    const bClient = await db.client.create({ data: { orgId: orgB.id, name: "Delete B", email: mkEmail("del-b") } });
    cleanupClients.push(aClient.id, bClient.id);

    // MEMBER of A cannot delete.
    setSession(memberA);
    const memberRes = await deleteClientAction(orgA.slug, aClient.id);
    expect(memberRes.error).toBe("FORBIDDEN");
    expect(await db.client.findUnique({ where: { id: aClient.id } })).not.toBeNull();

    // OWNER of A deletes.
    setSession(ownerA);
    const ownerRes = await deleteClientAction(orgA.slug, aClient.id);
    expect(ownerRes.ok).toBe(true);
    expect(await db.client.findUnique({ where: { id: aClient.id } })).toBeNull();
    cleanupClients.splice(cleanupClients.indexOf(aClient.id), 1);

    // Org A owner deleting Org B's client -> NOT_FOUND, row stays.
    const crossRes = await deleteClientAction(orgA.slug, bClient.id);
    expect(crossRes.error).toBe("NOT_FOUND");
    expect(await db.client.findUnique({ where: { id: bClient.id } })).not.toBeNull();
  });

  it("case 7: a client that has invoices cannot be deleted (HAS_INVOICES)", async () => {
    const client = await db.client.create({ data: { orgId: orgA.id, name: "Has Invoices", email: mkEmail("inv-client") } });
    cleanupClients.push(client.id);
    for (let i = 1; i <= 3; i++) {
      const inv = await db.invoice.create({
        data: {
          orgId: orgA.id,
          clientId: client.id,
          number: i,
          status: "DRAFT",
          currency: "GBP",
          dueDate: new Date("2027-01-01"),
        },
      });
      cleanupInvoices.push(inv.id);
    }

    setSession(ownerA);
    const res = await deleteClientAction(orgA.slug, client.id);
    expect(res.ok).toBe(false);
    expect(res.error).toBe("HAS_INVOICES");
    expect(res.invoiceCount).toBe(3);
    expect(res.message).toContain("3 invoices");
    expect(await db.client.findUnique({ where: { id: client.id } })).not.toBeNull();
  });

  it("case 8: duplicate email in the same org returns a warning unless confirmDuplicate=true; same email in a different org gives no warning", async () => {
    const dupEmail = `dup.${RUN_SUFFIX}@example.com`;
    const existing = await db.client.create({ data: { orgId: orgA.id, name: "Existing", email: dupEmail } });
    cleanupClients.push(existing.id);

    setSession(ownerA);

    // First attempt: duplicate -> warning, not created.
    const form1 = new FormData();
    form1.append("name", "Dup 1");
    form1.append("email", dupEmail);
    const res1 = await createClientAction(orgA.slug, undefined, form1);
    expect(res1.ok).toBe(false);
    expect(res1.duplicateEmail).toBe(true);

    // Second attempt with confirmDuplicate=true -> created.
    const form2 = new FormData();
    form2.append("name", "Dup 2");
    form2.append("email", dupEmail);
    form2.append("confirmDuplicate", "true");
    await createClientViaAction(orgA.slug, ownerA, form2);
    const dupRow = await db.client.findFirst({ where: { email: dupEmail, orgId: orgA.id }, orderBy: { createdAt: "desc" } });
    expect(dupRow?.name).toBe("Dup 2");
    if (dupRow) cleanupClients.push(dupRow.id);

    // Same email in a different org -> no warning (orgB has no existing client with this email).
    const existingB = await tenantDb(orgB.id).client.findFirst({ where: { email: dupEmail } });
    expect(existingB).toBeNull();
    setSession(ownerB);
    const form3 = new FormData();
    form3.append("name", "Org B Dup");
    form3.append("email", dupEmail);
    await createClientViaAction(orgB.slug, ownerB, form3);
    const orgBDup = await db.client.findFirst({ where: { email: dupEmail, orgId: orgB.id } });
    expect(orgBDup).not.toBeNull();
    if (orgBDup) cleanupClients.push(orgBDup.id);
  });

  it("case 9: getClientForOrg returns null for another org's client id", async () => {
    const bClient = await db.client.create({ data: { orgId: orgB.id, name: "Org B Client", email: mkEmail("ctx-b") } });
    cleanupClients.push(bClient.id);

    const ctxA = ctxFor(orgA, ownerA.id, "OWNER");
    expect(await getClientForOrg(ctxA, bClient.id)).toBeNull();

    const ctxB = ctxFor(orgB, ownerB.id, "OWNER");
    expect(await getClientForOrg(ctxB, bClient.id)).not.toBeNull();
    expect((await getClientForOrg(ctxB, bClient.id))!.id).toBe(bClient.id);
  });

  it("case 10: Overview clients count is tenant-scoped after creating clients in both orgs", async () => {
    const baselineA = (await tenantDb(orgA.id).client.count()) as number;
    const baselineB = (await tenantDb(orgB.id).client.count()) as number;

    const ovAEmail = mkEmail("ov-a");
    const formA = new FormData();
    formA.append("name", "Overview A");
    formA.append("email", ovAEmail);
    await createClientViaAction(orgA.slug, ownerA, formA);

    const ovB1Email = mkEmail("ov-b1");
    const formB1 = new FormData();
    formB1.append("name", "Overview B1");
    formB1.append("email", ovB1Email);
    await createClientViaAction(orgB.slug, ownerB, formB1);
    const ovB2Email = mkEmail("ov-b2");
    const formB2 = new FormData();
    formB2.append("name", "Overview B2");
    formB2.append("email", ovB2Email);
    await createClientViaAction(orgB.slug, ownerB, formB2);

    const aCount = await tenantDb(orgA.id).client.count();
    const bCount = await tenantDb(orgB.id).client.count();
    expect(aCount).toBe(baselineA + 1);
    expect(bCount).toBe(baselineB + 2);
    // Org A's count never includes Org B's clients.
    expect(aCount).not.toBe(bCount);

    // Track the created clients for cleanup.
    const ovA = await db.client.findFirst({ where: { email: ovAEmail } });
    if (ovA) cleanupClients.push(ovA.id);
    const ovB1 = await db.client.findFirst({ where: { email: ovB1Email } });
    if (ovB1) cleanupClients.push(ovB1.id);
    const ovB2 = await db.client.findFirst({ where: { email: ovB2Email } });
    if (ovB2) cleanupClients.push(ovB2.id);
  });
});
