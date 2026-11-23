// src/tests/integration/isolation.test.ts
// Cross-tenant isolation tests against the isolated Neon `test` branch.
// Runs sequentially (fileParallelism: false) against TEST_DATABASE_URL.
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";

vi.mock("@/lib/auth", () => ({
  auth: vi.fn(),
}));
vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
}));

import { auth } from "@/lib/auth";
import { resolveOrgAccess } from "@/lib/tenant";
import { tenantDb } from "@/lib/tenant-db";
import { db } from "@/lib/db";
import { updateOrgNameAction } from "@/app/dashboard/[orgSlug]/settings/actions";
import bcrypt from "bcryptjs";
import type { Mock } from "vitest";

const PASSWORD = "Test1234";
const RUN_SUFFIX = `${Date.now()}-${Math.floor(Math.random() * 10000)}`;
const mkEmail = (name: string) => `${name}.${RUN_SUFFIX}@example.com`;
const mkSlug = (name: string) => `${name}-${RUN_SUFFIX}`;

let hash: string;
let userA: { id: string; email: string };
let userB: { id: string; email: string };
let userC: { id: string; email: string };
let userD: { id: string; email: string };
let orgA: { id: string; name: string; slug: string };
let orgB: { id: string; name: string; slug: string };
let orgAClient1: { id: string };
let orgAClient2: { id: string };
let orgBClient1: { id: string };
let orgBClient2: { id: string };
let orgAInv1: { id: string };
let orgAInv2: { id: string };
let orgBInv1: { id: string };
let orgBInv2: { id: string };
let orgBItem1: { id: string };
let orgBItem2: { id: string };
let createdClientId: string | null = null;
const cleanupUsers: string[] = [];
const cleanupOrgs: string[] = [];

beforeAll(async () => {
  hash = await bcrypt.hash(PASSWORD, 12);

  userA = await db.user.create({
    data: { email: mkEmail("user-a"), name: "User A", passwordHash: hash },
  });
  userB = await db.user.create({
    data: { email: mkEmail("user-b"), name: "User B", passwordHash: hash },
  });
  userC = await db.user.create({
    data: { email: mkEmail("user-c"), name: "User C", passwordHash: hash },
  });
  userD = await db.user.create({
    data: { email: mkEmail("user-d"), name: "User D", passwordHash: hash },
  });
  cleanupUsers.push(userA.id, userB.id, userC.id, userD.id);

  orgA = await db.organization.create({
    data: { name: `Org A ${RUN_SUFFIX}`, slug: mkSlug("org-a"), plan: "FREE", defaultCurrency: "GBP" },
  });
  orgB = await db.organization.create({
    data: { name: `Org B ${RUN_SUFFIX}`, slug: mkSlug("org-b"), plan: "FREE", defaultCurrency: "GBP" },
  });
  cleanupOrgs.push(orgA.id, orgB.id);

  await db.membership.create({ data: { userId: userA.id, orgId: orgA.id, role: "OWNER" } });
  await db.membership.create({ data: { userId: userB.id, orgId: orgB.id, role: "OWNER" } });
  await db.membership.create({ data: { userId: userC.id, orgId: orgA.id, role: "MEMBER" } });

  orgAClient1 = await db.client.create({
    data: { orgId: orgA.id, name: "Org A Client 1", email: "a1@example.com" },
  });
  orgAClient2 = await db.client.create({
    data: { orgId: orgA.id, name: "Org A Client 2", email: "a2@example.com" },
  });
  orgBClient1 = await db.client.create({
    data: { orgId: orgB.id, name: "Org B Client 1", email: "b1@example.com" },
  });
  orgBClient2 = await db.client.create({
    data: { orgId: orgB.id, name: "Org B Client 2", email: "b2@example.com" },
  });

  orgAInv1 = await db.invoice.create({
    data: { orgId: orgA.id, clientId: orgAClient1.id, number: 100, status: "DRAFT", currency: "GBP", dueDate: new Date("2027-01-01") },
  });
  orgAInv2 = await db.invoice.create({
    data: { orgId: orgA.id, clientId: orgAClient2.id, number: 101, status: "DRAFT", currency: "GBP", dueDate: new Date("2027-01-02") },
  });
  orgBInv1 = await db.invoice.create({
    data: { orgId: orgB.id, clientId: orgBClient1.id, number: 100, status: "DRAFT", currency: "GBP", dueDate: new Date("2027-01-01") },
  });
  orgBInv2 = await db.invoice.create({
    data: { orgId: orgB.id, clientId: orgBClient2.id, number: 101, status: "DRAFT", currency: "GBP", dueDate: new Date("2027-01-02") },
  });

  await db.invoiceItem.create({ data: { invoiceId: orgAInv1.id, description: "Item 1", quantity: 1, unitAmount: 1000 } });
  await db.invoiceItem.create({ data: { invoiceId: orgAInv1.id, description: "Item 2", quantity: 2, unitAmount: 2000 } });
  await db.invoiceItem.create({ data: { invoiceId: orgAInv2.id, description: "Item 3", quantity: 3, unitAmount: 3000 } });
  await db.invoiceItem.create({ data: { invoiceId: orgAInv2.id, description: "Item 4", quantity: 4, unitAmount: 4000 } });
  orgBItem1 = await db.invoiceItem.create({
    data: { invoiceId: orgBInv1.id, description: "Org B Item 1", quantity: 1, unitAmount: 1000 },
  });
  orgBItem2 = await db.invoiceItem.create({
    data: { invoiceId: orgBInv1.id, description: "Org B Item 2", quantity: 2, unitAmount: 2000 },
  });
});

afterAll(async () => {
  const isString = (x: unknown): x is string => typeof x === "string" && x.length > 0;
  const safeDeleteMany = (model: keyof typeof db, where: Record<string, unknown>) => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return (db as any)[model].deleteMany({ where }).catch(() => undefined);
  };
  safeDeleteMany("invoiceItem", { id: { in: [orgBItem1.id, orgBItem2.id].filter(isString) } });
  safeDeleteMany("invoiceItem", { id: { in: [createdClientId].filter(isString) } });
  safeDeleteMany("invoice", {
    id: { in: [orgAInv1.id, orgAInv2.id, orgBInv1.id, orgBInv2.id].filter(isString) },
  });
  safeDeleteMany("client", {
    id: {
      in: [
        orgAClient1.id,
        orgAClient2.id,
        orgBClient1.id,
        orgBClient2.id,
        createdClientId,
      ].filter(isString),
    },
  });
  safeDeleteMany("membership", { orgId: { in: cleanupOrgs.filter(isString) } });
  safeDeleteMany("organization", { id: { in: cleanupOrgs.filter(isString) } });
  safeDeleteMany("user", { id: { in: cleanupUsers.filter(isString) } });
});

describe("cross-tenant isolation (Neon test branch)", () => {
  it("case 1: non-members get not_member for both orgs; invalid slugs get not_member", async () => {
    expect(await resolveOrgAccess(userA.id, orgB.slug)).toEqual({ ok: false, reason: "not_member" });
    expect(await resolveOrgAccess(userD.id, orgA.slug)).toEqual({ ok: false, reason: "not_member" });
    expect(await resolveOrgAccess(userD.id, orgB.slug)).toEqual({ ok: false, reason: "not_member" });
    expect(await resolveOrgAccess(userA.id, "ABC")).toEqual({ ok: false, reason: "not_member" });
    expect(await resolveOrgAccess(userA.id, "bad slug!")).toEqual({ ok: false, reason: "not_member" });
    expect(await resolveOrgAccess(userA.id, "")).toEqual({ ok: false, reason: "not_member" });
  });

  it("case 2: MEMBER is forbidden for OWNER-only access; ok as MEMBER; OWNER ok", async () => {
    expect(await resolveOrgAccess(userC.id, orgA.slug, "OWNER")).toEqual({ ok: false, reason: "forbidden" });
    const asMember = await resolveOrgAccess(userC.id, orgA.slug, "MEMBER");
    if (!asMember.ok) throw new Error("expected MEMBER access to be ok");
    expect(asMember.role).toBe("MEMBER");
    const asOwner = await resolveOrgAccess(userA.id, orgA.slug, "OWNER");
    expect(asOwner.ok).toBe(true);
    if (asOwner.ok) {
      expect(asOwner.org.name).toBe(orgA.name);
      expect(asOwner.userId).toBe(userA.id);
    }
  });

  it("case 3: denied results contain no org data", async () => {
    const notMember = await resolveOrgAccess(userD.id, orgA.slug);
    expect(notMember.ok).toBe(false);
    expect("org" in notMember).toBe(false);
    const forbidden = await resolveOrgAccess(userC.id, orgA.slug, "OWNER");
    expect(forbidden.ok).toBe(false);
    expect("org" in forbidden).toBe(false);
  });

  it("case 4: tenantDb reads only the caller's org rows", async () => {
    const clients = (await tenantDb(orgA.id).client.findMany()) as { id: string; orgId: string }[];
    expect(clients.length).toBe(2);
    expect(clients.every((c) => c.orgId === orgA.id)).toBe(true);
    const invoices = (await tenantDb(orgA.id).invoice.findMany()) as { id: string; orgId: string }[];
    expect(invoices.length).toBe(2);
    expect(invoices.every((i) => i.orgId === orgA.id)).toBe(true);
  });

  it("case 5: findUnique/findFirst/count return nothing for other org ids", async () => {
    expect(await tenantDb(orgA.id).client.findUnique({ where: { id: orgBClient1.id } })).toBeNull();
    expect(await tenantDb(orgA.id).client.findFirst({ where: { id: orgBClient1.id } })).toBeNull();
    expect(await tenantDb(orgA.id).client.count({ where: { id: orgBClient1.id } })).toBe(0);
    expect(await tenantDb(orgA.id).invoice.findUnique({ where: { id: orgBInv1.id } })).toBeNull();
    expect(await tenantDb(orgA.id).invoice.findFirst({ where: { id: orgBInv1.id } })).toBeNull();
    expect(await tenantDb(orgA.id).invoice.count({ where: { id: orgBInv1.id } })).toBe(0);
  });

  it("case 6: cross-tenant writes affect nothing and other org rows stay unchanged", async () => {
    const before = await db.client.findUnique({ where: { id: orgBClient1.id }, select: { name: true } });
    await expect(
      tenantDb(orgA.id).client.update({ where: { id: orgBClient1.id }, data: { name: "hacked" } }),
    ).rejects.toThrow();
    const updatedMany = (await tenantDb(orgA.id).client.updateMany({
      where: { id: orgBClient1.id },
      data: { name: "hacked" },
    })) as { count: number };
    expect(updatedMany.count).toBe(0);
    await expect(tenantDb(orgA.id).invoice.delete({ where: { id: orgBInv1.id } })).rejects.toThrow();
    const deletedMany = (await tenantDb(orgA.id).invoice.deleteMany({ where: { id: orgBInv1.id } })) as {
      count: number;
    };
    expect(deletedMany.count).toBe(0);
    const after = await db.client.findUnique({ where: { id: orgBClient1.id }, select: { name: true } });
    expect(after?.name).toBe(before?.name);
    const invoice = await db.invoice.findUnique({ where: { id: orgBInv1.id } });
    expect(invoice).not.toBeNull();
  });

  it("case 7: create forces orgId to the caller's org and rejects a forged one", async () => {
    await expect(
      tenantDb(orgA.id).client.create({
        data: { orgId: orgB.id, name: "bad", email: "bad@example.com" },
      }),
    ).rejects.toThrow();
    const created = await tenantDb(orgA.id).client.create({
      data: { name: "good", email: "good@example.com" },
    });
    createdClientId = (created as { id: string }).id;
    const row = await db.client.findUnique({ where: { id: createdClientId } });
    expect(row?.orgId).toBe(orgA.id);
    expect(row?.name).toBe("good");
  });

  it("case 8: InvoiceItem is scoped through its invoice relation", async () => {
    const items = (await tenantDb(orgA.id).invoiceItem.findMany()) as { id: string }[];
    expect(items.length).toBe(4);
    expect(items.every((i) => i.id !== orgBItem1.id && i.id !== orgBItem2.id)).toBe(true);
    expect(await tenantDb(orgA.id).invoiceItem.findUnique({ where: { id: orgBItem1.id } })).toBeNull();
    expect(await tenantDb(orgA.id).invoiceItem.count({ where: { id: orgBItem2.id } })).toBe(0);
  });

  it("case 9: invoice number is unique per org, not global", async () => {
    const orgBInvoice = await db.invoice.findFirst({ where: { orgId: orgB.id, number: 100 } });
    expect(orgBInvoice).not.toBeNull();
    await expect(
      tenantDb(orgA.id).invoice.create({
        data: {
          clientId: orgAClient1.id,
          number: 100,
          status: "DRAFT",
          currency: "GBP",
          dueDate: new Date("2027-06-01"),
        },
      }),
    ).rejects.toThrow();
  });

  it("case 10: deleting an organization cascades and does not touch the other org", async () => {
    await db.organization.delete({ where: { id: orgB.id } });
    expect(await db.membership.count({ where: { orgId: orgB.id } })).toBe(0);
    expect(await db.client.count({ where: { orgId: orgB.id } })).toBe(0);
    expect(await db.invoice.count({ where: { orgId: orgB.id } })).toBe(0);
    expect(await db.invoiceItem.count({ where: { invoice: { orgId: orgB.id } } })).toBe(0);
    expect(await db.membership.count({ where: { userId: userB.id } })).toBe(0);
    const clients = (await tenantDb(orgA.id).client.findMany()) as { id: string }[];
    expect(clients.length).toBe(3);
    const invoices = (await tenantDb(orgA.id).invoice.findMany()) as { id: string }[];
    expect(invoices.length).toBe(2);
  });

  it("case 11: updateOrgNameAction enforces RBAC and ignores a forged orgId field", async () => {
    const mockAuth = auth as unknown as Mock;
    const form = (name: string) => {
      const formData = new FormData();
      formData.append("org-name", name);
      return formData;
    };

    // OWNER succeeds; forged hidden orgId field is ignored.
    mockAuth.mockResolvedValue({ user: { id: userA.id, email: userA.email, name: "User A" } });
    const forged = new FormData();
    forged.append("org-name", "Renamed Co");
    forged.append("orgId", orgB.id);
    const ownerResult = await updateOrgNameAction(orgA.slug, undefined, forged);
    expect(ownerResult.error).toBeUndefined();
    expect(ownerResult.message).toContain("updated");
    const renamed = await db.organization.findUnique({ where: { id: orgA.id } });
    expect(renamed?.name).toBe("Renamed Co");
    expect(renamed?.slug).toBe(orgA.slug);
    const untouched = await db.organization.findUnique({ where: { id: orgB.id } });
    expect(untouched?.name).not.toBe("Renamed Co");

    // MEMBER gets FORBIDDEN; DB unchanged.
    mockAuth.mockResolvedValue({ user: { id: userC.id, email: userC.email, name: "User C" } });
    const memberResult = await updateOrgNameAction(orgA.slug, undefined, form("Attempted"));
    expect(memberResult.error).toBe("FORBIDDEN");
    expect((await db.organization.findUnique({ where: { id: orgA.id } }))?.name).toBe("Renamed Co");

    // Non-member gets NOT_FOUND.
    mockAuth.mockResolvedValue({ user: { id: userD.id, email: userD.email, name: "User D" } });
    const nonMemberResult = await updateOrgNameAction(orgA.slug, undefined, form("Nope"));
    expect(nonMemberResult.error).toBe("NOT_FOUND");

    // Unauthenticated gets UNAUTHENTICATED.
    mockAuth.mockResolvedValue(null);
    const unauthResult = await updateOrgNameAction(orgA.slug, undefined, form("Nope"));
    expect(unauthResult.error).toBe("UNAUTHENTICATED");
  });

  it("case 12: one user cannot have two memberships in one org", async () => {
    const userE = await db.user.create({
      data: { email: mkEmail("user-e"), name: "User E", passwordHash: hash },
    });
    cleanupUsers.push(userE.id);
    await db.membership.create({ data: { userId: userE.id, orgId: orgA.id, role: "MEMBER" } });
    await expect(
      db.membership.create({ data: { userId: userE.id, orgId: orgA.id, role: "OWNER" } }),
    ).rejects.toThrow();
  });
});
