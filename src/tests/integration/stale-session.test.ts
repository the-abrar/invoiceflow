// src/tests/integration/stale-session.test.ts
// Stale-session handling: a JWT session whose User row has been deleted
// (e.g. user removed in Prisma Studio while the browser holds a valid cookie).
// Runs against the isolated Neon `test` branch.
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";

vi.mock("@/lib/auth", () => ({
  auth: vi.fn(),
}));
vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
}));

import { auth } from "@/lib/auth";
import { getSessionUser } from "@/lib/session";
import { requireOrgAction } from "@/lib/tenant";
import { createOrgAction } from "@/app/dashboard/actions";
import { db } from "@/lib/db";
import type { Mock } from "vitest";
import type { ActionState } from "@/app/dashboard/actions";

const PASSWORD = "Test1234";
const RUN_SUFFIX = `${Date.now()}-${Math.floor(Math.random() * 10000)}`;
const mkEmail = (name: string) => `${name}.${RUN_SUFFIX}@example.com`;
const mkSlug = (name: string) => `${name}-${RUN_SUFFIX}`;

let hash: string;
let user: { id: string; email: string; name: string | null };
let slug: string;
const cleanupUsers: string[] = [];
const cleanupOrgs: string[] = [];

beforeAll(async () => {
  hash = await (await import("bcryptjs")).default.hash(PASSWORD, 12);

  user = await db.user.create({
    data: { email: mkEmail("stale-user"), name: "Stale User", passwordHash: hash },
  });
  cleanupUsers.push(user.id);

  slug = mkSlug("stale-org");
});

afterAll(async () => {
  const isString = (x: unknown): x is string => typeof x === "string" && x.length > 0;
  const safeDeleteMany = (model: keyof typeof db, where: Record<string, unknown>) => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return (db as any)[model].deleteMany({ where }).catch(() => undefined);
  };
  safeDeleteMany("membership", { orgId: { in: cleanupOrgs.filter(isString) } });
  safeDeleteMany("organization", { id: { in: cleanupOrgs.filter(isString) } });
  safeDeleteMany("user", { id: { in: cleanupUsers.filter(isString) } });
});

describe("stale session (user row deleted while JWT still valid)", () => {
  it("getSessionUser returns stale when the user row is missing", async () => {
    const mockAuth = auth as unknown as Mock;
    mockAuth.mockResolvedValue({ user: { id: user.id, email: user.email, name: user.name } });

    await db.user.delete({ where: { id: user.id } });

    const state = await getSessionUser();
    expect(state.kind).toBe("stale");
  });

  it("createOrgAction returns a friendly error and creates nothing when the user is stale", async () => {
    const mockAuth = auth as unknown as Mock;

    const staleUserEmail = mkEmail("stale-user-2");
    await db.user.create({
      data: { email: staleUserEmail, name: "Stale User 2", passwordHash: hash },
    });
    const staleUser = await db.user.findUnique({
      where: { email: staleUserEmail },
    });
    if (!staleUser) throw new Error("stale user not found");
    cleanupUsers.push(staleUser.id);

    mockAuth.mockResolvedValue({ user: { id: staleUser.id, email: staleUser.email, name: staleUser.name } });
    await db.user.delete({ where: { id: staleUser.id } });

    const formData = new FormData();
    formData.append("name", "Stale Org");

    const result = (await createOrgAction(undefined, formData)) as ActionState;
    expect(result.message).toContain("session expired");
    expect(result.fieldErrors).toBeUndefined();

    // No organization was created.
    const orgCount = await db.organization.count({ where: { name: "Stale Org" } });
    expect(orgCount).toBe(0);
    expect(cleanupOrgs.length).toBe(0);
  });

  it("requireOrgAction returns UNAUTHENTICATED when the user row is missing", async () => {
    const mockAuth = auth as unknown as Mock;
    mockAuth.mockResolvedValue({ user: { id: user.id, email: user.email, name: user.name } });

    const result = await requireOrgAction(slug, "team:invite");
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toBe("UNAUTHENTICATED");
    }
  });
});
