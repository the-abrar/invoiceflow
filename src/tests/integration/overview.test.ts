// src/tests/integration/overview.test.ts
// Tenant-scoped Overview counts: Org A's counts never include Org B's rows.
// Runs against the isolated Neon `test` branch.
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";

vi.mock("@/lib/auth", () => ({
  auth: vi.fn(),
}));
vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
}));

import { auth } from "@/lib/auth";
import { tenantDb } from "@/lib/tenant-db";
import { db } from "@/lib/db";
import bcrypt from "bcryptjs";
import type { Mock } from "vitest";

const PASSWORD = "Test1234";
const RUN_SUFFIX = `${Date.now()}-${Math.floor(Math.random() * 10000)}`;
const mkEmail = (name: string) => `${name}.${RUN_SUFFIX}@example.com`;
const mkSlug = (name: string) => `${name}-${RUN_SUFFIX}`;

let hash: string;
let ownerA: { id: string; email: string; name: string | null };
let ownerB: { id: string; email: string; name: string | null };
let orgA: { id: string; name: string; slug: string };
let orgB: { id: string; name: string; slug: string };

const cleanupUsers: string[] = [];
const cleanupOrgs: string[] = [];

const mockAuth = auth as unknown as Mock;

function setSession(user: { id: string; email: string; name: string | null }) {
  mockAuth.mockResolvedValue({ user });
}

beforeAll(async () => {
  hash = await bcrypt.hash(PASSWORD, 12);

  ownerA = await db.user.create({
    data: { email: mkEmail("owner-a"), name: "Owner A", passwordHash: hash },
  });
  ownerB = await db.user.create({
    data: { email: mkEmail("owner-b"), name: "Owner B", passwordHash: hash },
  });
  cleanupUsers.push(ownerA.id, ownerB.id);

  orgA = await db.organization.create({
    data: { name: `Org A ${RUN_SUFFIX}`, slug: mkSlug("org-a"), plan: "FREE", defaultCurrency: "GBP" },
  });
  orgB = await db.organization.create({
    data: { name: `Org B ${RUN_SUFFIX}`, slug: mkSlug("org-b"), plan: "FREE", defaultCurrency: "GBP" },
  });
  cleanupOrgs.push(orgA.id, orgB.id);

  await db.membership.create({ data: { userId: ownerA.id, orgId: orgA.id, role: "OWNER" } });
  await db.membership.create({ data: { userId: ownerB.id, orgId: orgB.id, role: "OWNER" } });

  // Org A: 2 members (ownerA + ownerB), 1 pending invite, 1 client, 1 invoice
  await db.membership.create({ data: { userId: ownerB.id, orgId: orgA.id, role: "MEMBER" } });
  await db.invitation.create({
    data: {
      orgId: orgA.id,
      email: mkEmail("inv-a"),
      role: "MEMBER",
      token: `hash-a-${RUN_SUFFIX}`,
      expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
      acceptedAt: null,
    },
  });
  const orgAClient = await db.client.create({
    data: { orgId: orgA.id, name: "Client A1", email: mkEmail("client-a1") },
  });
  await db.invoice.create({
    data: { orgId: orgA.id, clientId: orgAClient.id, number: 1, status: "DRAFT", dueDate: new Date() },
  });

  // Org B: 1 member, 0 pending invites, 2 clients, 3 invoices
  const orgBClient1 = await db.client.create({
    data: { orgId: orgB.id, name: "Client B1", email: mkEmail("client-b1") },
  });
  const orgBClient2 = await db.client.create({
    data: { orgId: orgB.id, name: "Client B2", email: mkEmail("client-b2") },
  });
  await db.invoice.create({
    data: { orgId: orgB.id, clientId: orgBClient1.id, number: 1, status: "SENT", dueDate: new Date() },
  });
  await db.invoice.create({
    data: { orgId: orgB.id, clientId: orgBClient2.id, number: 2, status: "PAID", dueDate: new Date() },
  });
  await db.invoice.create({
    data: { orgId: orgB.id, clientId: orgBClient1.id, number: 3, status: "DRAFT", dueDate: new Date() },
  });
});

afterAll(async () => {
  const isString = (x: unknown): x is string => typeof x === "string" && x.length > 0;
  const safeDeleteMany = (model: keyof typeof db, where: Record<string, unknown>) => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return (db as any)[model].deleteMany({ where }).catch(() => undefined);
  };
  safeDeleteMany("invoiceItem", { invoice: { orgId: { in: cleanupOrgs.filter(isString) } } });
  safeDeleteMany("invoice", { orgId: { in: cleanupOrgs.filter(isString) } });
  safeDeleteMany("client", { orgId: { in: cleanupOrgs.filter(isString) } });
  safeDeleteMany("invitation", { orgId: { in: cleanupOrgs.filter(isString) } });
  safeDeleteMany("membership", { orgId: { in: cleanupOrgs.filter(isString) } });
  safeDeleteMany("organization", { id: { in: cleanupOrgs.filter(isString) } });
  safeDeleteMany("user", { id: { in: cleanupUsers.filter(isString) } });
});

describe("Overview counts are tenant-scoped", () => {
  it("Org A's counts never include Org B's rows", async () => {
    setSession(ownerA);

    const orgAResults = await Promise.all([
      (tenantDb(orgA.id).membership.count()) as Promise<number>,
      (tenantDb(orgA.id).invitation.count({
        where: { acceptedAt: null, expiresAt: { gt: new Date() } },
      })) as Promise<number>,
      (tenantDb(orgA.id).client.count()) as Promise<number>,
      (tenantDb(orgA.id).invoice.count()) as Promise<number>,
    ]);

    const orgBResults = await Promise.all([
      (tenantDb(orgB.id).membership.count()) as Promise<number>,
      (tenantDb(orgB.id).invitation.count({
        where: { acceptedAt: null, expiresAt: { gt: new Date() } },
      })) as Promise<number>,
      (tenantDb(orgB.id).client.count()) as Promise<number>,
      (tenantDb(orgB.id).invoice.count()) as Promise<number>,
    ]);

    const [aMembers, aPending, aClients, aInvoices] = orgAResults;
    const [bMembers, bPending, bClients, bInvoices] = orgBResults;

    // Org A: 2 members, 1 pending invite, 1 client, 1 invoice
    expect(aMembers).toBe(2);
    expect(aPending).toBe(1);
    expect(aClients).toBe(1);
    expect(aInvoices).toBe(1);

    // Org B: 1 member, 0 pending invites, 2 clients, 3 invoices
    expect(bMembers).toBe(1);
    expect(bPending).toBe(0);
    expect(bClients).toBe(2);
    expect(bInvoices).toBe(3);

    // Cross-check: Org A's counts never equal Org B's counts for any metric
    expect(aMembers).not.toBe(bMembers);
    expect(aPending).not.toBe(bPending);
    expect(aClients).not.toBe(bClients);
    expect(aInvoices).not.toBe(bInvoices);
  });
});
