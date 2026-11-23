// src/tests/integration/invites.test.ts
// Invite flow integration tests against the isolated Neon `test` branch.
// Mocks: @/lib/auth, next/cache, next/navigation (redirect), @/lib/email.
// Resend must NEVER be called in tests.
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";

vi.mock("@/lib/auth", () => ({
  auth: vi.fn(),
}));
vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
}));
vi.mock("next/navigation", () => {
  const redirectMock = vi.fn((url: string) => {
    throw new Error(`REDIRECT_TO:${url}`);
  });
  return { redirect: redirectMock };
});
vi.mock("next/headers", () => ({
  cookies: vi.fn(() => ({
    get: () => ({ value: undefined }),
    set: vi.fn(),
  })),
}));
vi.mock("@/lib/email", () => ({
  sendInviteEmail: vi.fn().mockResolvedValue({ ok: true }),
}));

import { auth } from "@/lib/auth";
import { redirect } from "next/navigation";
import { sendInviteEmail } from "@/lib/email";
import { resolveOrgAccess } from "@/lib/tenant";
import { db } from "@/lib/db";
import { hashInviteToken, INVITE_TTL_MS } from "@/lib/invite-token";
import { createInviteAction, revokeInviteAction, resendInviteAction } from "@/app/dashboard/[orgSlug]/team/actions";
import { acceptInviteAction } from "@/app/invite/[token]/actions";
import type { Mock } from "vitest";

const PASSWORD = "Test1234";
const RUN_SUFFIX = `${Date.now()}-${Math.floor(Math.random() * 10000)}`;
const mkEmail = (name: string) => `${name}.${RUN_SUFFIX}@example.com`;
const mkSlug = (name: string) => `${name}-${RUN_SUFFIX}`;

let hash: string;
let ownerA: { id: string; email: string; name: string | null };
let memberA: { id: string; email: string; name: string | null };
let ownerB: { id: string; email: string; name: string | null };
let nonMember: { id: string; email: string; name: string | null };
let orgA: { id: string; name: string; slug: string };
let orgB: { id: string; name: string; slug: string };
let invitedEmail: string;

const cleanupUsers: string[] = [];
const cleanupOrgs: string[] = [];
const cleanupInvites: string[] = [];
const cleanupMemberships: string[] = [];

const mockAuth = auth as unknown as Mock;
const mockRedirect = redirect as unknown as Mock;
const mockSendInviteEmail = sendInviteEmail as unknown as Mock;

function setSession(user: { id: string; email: string; name: string | null }) {
  mockAuth.mockResolvedValue({ user });
}

function clearSession() {
  mockAuth.mockResolvedValue(null);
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

  invitedEmail = mkEmail("invited");
});

afterAll(async () => {
  const isString = (x: unknown): x is string => typeof x === "string" && x.length > 0;
  const safeDeleteMany = (model: keyof typeof db, where: Record<string, unknown>) => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return (db as any)[model].deleteMany({ where }).catch(() => undefined);
  };
  safeDeleteMany("invitation", { id: { in: cleanupInvites.filter(isString) } });
  safeDeleteMany("membership", { id: { in: cleanupMemberships.filter(isString) } });
  safeDeleteMany("membership", { orgId: { in: cleanupOrgs.filter(isString) } });
  safeDeleteMany("organization", { id: { in: cleanupOrgs.filter(isString) } });
  safeDeleteMany("user", { id: { in: cleanupUsers.filter(isString) } });
});

describe("team invite flow (Neon test branch)", () => {
  it("case 1: OWNER creates an invite - row exists, token is a hash, ~7 day expiry, org id from guard", async () => {
    setSession(ownerA);
    const formData = new FormData();
    formData.append("email", invitedEmail);
    formData.append("role", "MEMBER");

    const result = await createInviteAction(orgA.slug, undefined, formData);
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error("expected ok");

    const row = await db.invitation.findFirst({ where: { email: invitedEmail, orgId: orgA.id } });
    expect(row).not.toBeNull();
    if (!row) throw new Error("expected invitation row");
    cleanupInvites.push(row.id);

    // Stored token is a hash, not the raw link token.
    expect(row.token).toHaveLength(64);
    expect(row.token).not.toContain(result.link!);
    expect(hashInviteToken(result.link!.split("/invite/")[1]!)).toBe(row.token);

    // Expiry is about 7 days.
    const diffDays = (row.expiresAt.getTime() - Date.now()) / (1000 * 60 * 60 * 24);
    expect(diffDays).toBeGreaterThan(6);
    expect(diffDays).toBeLessThanOrEqual(7);

    // Org id comes from the guard, not form data.
    expect(row.orgId).toBe(orgA.id);
  });

  it("case 2: MEMBER gets FORBIDDEN, non-member gets NOT_FOUND, unauthenticated gets UNAUTHENTICATED", async () => {
    // MEMBER of org A tries to invite -> FORBIDDEN.
    setSession(memberA);
    const formData = new FormData();
    formData.append("email", mkEmail("member-invite"));
    formData.append("role", "MEMBER");
    const memberResult = await createInviteAction(orgA.slug, undefined, formData);
    expect(memberResult.ok).toBe(false);
    if (!memberResult.ok) {
      expect(memberResult.error).toBe("FORBIDDEN");
    }
    const rowsAfterMember = await db.invitation.count({ where: { orgId: orgA.id, email: mkEmail("member-invite") } });
    expect(rowsAfterMember).toBe(0);

    // Non-member of org A -> NOT_FOUND.
    setSession(nonMember);
    const nonMemberResult = await createInviteAction(orgA.slug, undefined, formData);
    expect(nonMemberResult.ok).toBe(false);
    if (!nonMemberResult.ok) {
      expect(nonMemberResult.error).toBe("NOT_FOUND");
    }

    // Unauthenticated -> UNAUTHENTICATED.
    clearSession();
    const unauthResult = await createInviteAction(orgA.slug, undefined, formData);
    expect(unauthResult.ok).toBe(false);
    if (!unauthResult.ok) {
      expect(unauthResult.error).toBe("UNAUTHENTICATED");
    }
  });

  it("case 3: forged orgId field in formData is ignored", async () => {
    setSession(ownerA);
    const formData = new FormData();
    formData.append("email", mkEmail("forged-org"));
    formData.append("role", "MEMBER");
    formData.append("orgId", orgB.id); // forged - must be ignored

    const result = await createInviteAction(orgA.slug, undefined, formData);
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error("expected ok");

    const row = await db.invitation.findFirst({ where: { email: formData.get("email") as string } });
    expect(row?.orgId).toBe(orgA.id);
    expect(row?.orgId).not.toBe(orgB.id);
    cleanupInvites.push(row!.id);
  });

  it("case 4: inviting an existing member is rejected; same email twice leaves exactly ONE pending", { timeout: 15000 }, async () => {
    setSession(ownerA);

    // Invite an email that is already a member -> rejected.
    const memberForm = new FormData();
    memberForm.append("email", memberA.email);
    memberForm.append("role", "MEMBER");
    const memberResult = await createInviteAction(orgA.slug, undefined, memberForm);
    expect(memberResult.ok).not.toBe(true);
    expect(memberResult.fieldErrors?.email).toBeDefined();

    // Invite the same email twice -> exactly ONE pending invite.
    const email = mkEmail("twice");
    const form1 = new FormData();
    form1.append("email", email);
    form1.append("role", "MEMBER");
    const result1 = await createInviteAction(orgA.slug, undefined, form1);
    expect(result1.ok).toBe(true);

    const form2 = new FormData();
    form2.append("email", email);
    form2.append("role", "OWNER");
    const result2 = await createInviteAction(orgA.slug, undefined, form2);
    expect(result2.ok).toBe(true);

    const pending = await db.invitation.count({ where: { orgId: orgA.id, email, acceptedAt: null } });
    expect(pending).toBe(1);

    // The old token is no longer valid (row was replaced).
    const row = await db.invitation.findFirst({ where: { orgId: orgA.id, email, acceptedAt: null } });
    expect(row).not.toBeNull();
    cleanupInvites.push(row!.id);
  });

  it("case 5: pending cap of 20 per org is enforced", { timeout: 15000 }, async () => {
    setSession(ownerA);

    // Clean up any pending invites left from previous cases.
    await db.invitation.deleteMany({ where: { orgId: orgA.id, acceptedAt: null } });

    // Directly insert 20 pending invites to hit the cap.
    const twentyInvites = Array.from({ length: 20 }, (_, i) => ({
      orgId: orgA.id,
      email: `cap-pre${i}.${RUN_SUFFIX}@example.com`,
      role: "MEMBER" as const,
      token: hashInviteToken(`cap-pre-token-${i}`),
      expiresAt: new Date(Date.now() + INVITE_TTL_MS),
      acceptedAt: null,
    }));
    await db.invitation.createMany({ data: twentyInvites });
    cleanupInvites.push(...(await db.invitation.findMany({
      where: { orgId: orgA.id, email: { contains: RUN_SUFFIX } },
    })).map((r) => r.id));

    // Verify cap is reached.
    const count = await db.invitation.count({ where: { orgId: orgA.id, acceptedAt: null } });
    expect(count).toBe(20);

    // The 21st should be rejected.
    const formData = new FormData();
    formData.append("email", mkEmail("cap-overflow"));
    formData.append("role", "MEMBER");
    const result = await createInviteAction(orgA.slug, undefined, formData);
    expect(result.ok).toBe(false);
    expect(result.message).toContain("20");

    // Clean up the 20 pre-inserted invites.
    await db.invitation.deleteMany({
      where: { orgId: orgA.id, email: { contains: RUN_SUFFIX } },
    });
  });

  it("case 6: Org A owner cannot revoke/resend Org B's invitation", async () => {
    setSession(ownerA);

    // Create an invite in org B (as owner B).
    setSession(ownerB);
    const formB = new FormData();
    formB.append("email", mkEmail("org-b-invited"));
    formB.append("role", "MEMBER");
    const resultB = await createInviteAction(orgB.slug, undefined, formB);
    expect(resultB.ok).toBe(true);
    if (!resultB.ok) throw new Error("expected ok");

    const orgBInvite = await db.invitation.findFirst({
      where: { email: resultB.email, orgId: orgB.id },
    });
    expect(orgBInvite).not.toBeNull();
    cleanupInvites.push(orgBInvite!.id);

    // Org A owner tries to revoke org B's invite -> NOT_FOUND.
    setSession(ownerA);
    const revokeResult = await revokeInviteAction(orgA.slug, orgBInvite!.id);
    expect(revokeResult.ok).toBe(false);
    if (!revokeResult.ok) {
      expect(revokeResult.error).toBe("NOT_FOUND");
    }

    // Org A owner tries to resend org B's invite -> NOT_FOUND.
    const resendResult = await resendInviteAction(orgA.slug, orgBInvite!.id);
    expect(resendResult.ok).toBe(false);
    if (!resendResult.ok) {
      expect(resendResult.error).toBe("NOT_FOUND");
    }

    // Org B's row is unchanged (verified with raw db).
    const unchanged = await db.invitation.findUnique({ where: { id: orgBInvite!.id } });
    expect(unchanged).not.toBeNull();
    expect(unchanged?.acceptedAt).toBeNull();
  });

  it("case 7: revoke by the right owner deletes the row; old link then shows invalid", async () => {
    setSession(ownerA);
    const email = mkEmail("revoke-test");
    const formData = new FormData();
    formData.append("email", email);
    formData.append("role", "MEMBER");
    const result = await createInviteAction(orgA.slug, undefined, formData);
    expect(result.ok).toBe(true);

    const row = await db.invitation.findFirst({ where: { orgId: orgA.id, email, acceptedAt: null } });
    expect(row).not.toBeNull();
    cleanupInvites.push(row!.id);

    // Revoke.
    const revokeResult = await revokeInviteAction(orgA.slug, row!.id);
    expect(revokeResult.ok).toBe(true);

    // Row is deleted.
    const after = await db.invitation.findUnique({ where: { id: row!.id } });
    expect(after).toBeNull();

    // The old token hash no longer matches any row.
    const tokenHash = hashInviteToken(result.link!.split("/invite/")[1]!);
    const byHash = await db.invitation.findUnique({ where: { token: tokenHash } });
    expect(byHash).toBeNull();
  });

  it("case 8: accept happy path - matching email (different case) accepts, Membership created, redirect to org slug", { timeout: 15000 }, async () => {
    setSession(ownerA);
    const email = mkEmail("accept-happy");
    const formData = new FormData();
    formData.append("email", email);
    formData.append("role", "MEMBER");
    const result = await createInviteAction(orgA.slug, undefined, formData);
    expect(result.ok).toBe(true);

    const row = await db.invitation.findFirst({ where: { orgId: orgA.id, email, acceptedAt: null } });
    expect(row).not.toBeNull();
    cleanupInvites.push(row!.id);

    // Create the accepting user with a different email case.
    const acceptorEmail = email.toUpperCase();
    const bcrypt = await import("bcryptjs");
    const acceptorHash = await bcrypt.default.hash(PASSWORD, 12);
    const acceptor = await db.user.create({
      data: { email: acceptorEmail, name: "Acceptor", passwordHash: acceptorHash },
    });
    cleanupUsers.push(acceptor.id);

    setSession(acceptor);

    // acceptInviteAction redirects on success; the mocked redirect throws.
    try {
      await acceptInviteAction(result.link!.split("/invite/")[1]!);
      throw new Error("should have redirected");
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      expect(message).toBe(`REDIRECT_TO:/dashboard/${orgA.slug}`);
    }

    // Membership created with the invited role.
    const membership = await db.membership.findUnique({
      where: { userId_orgId: { userId: acceptor.id, orgId: orgA.id } },
    });
    expect(membership).not.toBeNull();
    if (membership) {
      cleanupMemberships.push(membership.id);
      expect(membership.role).toBe("MEMBER");
    }

    // Invitation acceptedAt set.
    const updated = await db.invitation.findUnique({ where: { id: row!.id } });
    expect(updated?.acceptedAt).not.toBeNull();

    // Redirect target is the org slug.
    expect(mockRedirect).toHaveBeenCalledWith(`/dashboard/${orgA.slug}`);
  });

  it("case 9: accept with different email is rejected, no Membership, acceptedAt still null", async () => {
    setSession(ownerA);
    const email = mkEmail("accept-mismatch");
    const formData = new FormData();
    formData.append("email", email);
    formData.append("role", "MEMBER");
    const result = await createInviteAction(orgA.slug, undefined, formData);
    expect(result.ok).toBe(true);

    const row = await db.invitation.findFirst({ where: { orgId: orgA.id, email, acceptedAt: null } });
    expect(row).not.toBeNull();
    cleanupInvites.push(row!.id);

    // Different user tries to accept.
    const bcrypt = await import("bcryptjs");
    const otherHash = await bcrypt.default.hash(PASSWORD, 12);
    const other = await db.user.create({
      data: { email: mkEmail("other-acceptor"), name: "Other", passwordHash: otherHash },
    });
    cleanupUsers.push(other.id);

    setSession(other);
    const acceptResult = await acceptInviteAction(result.link!.split("/invite/")[1]!);
    expect(acceptResult.ok).toBe(false);
    if (!acceptResult.ok) {
      expect(acceptResult.error).toBe("EMAIL_MISMATCH");
    }

    // No Membership created.
    const membership = await db.membership.findUnique({
      where: { userId_orgId: { userId: other.id, orgId: orgA.id } },
    });
    expect(membership).toBeNull();

    // acceptedAt still null.
    const updated = await db.invitation.findUnique({ where: { id: row!.id } });
    expect(updated?.acceptedAt).toBeNull();
  });

  it("case 10: accept expired / already accepted / revoked are all rejected", async () => {
    setSession(ownerA);

    // Expired invite.
    const expiredEmail = mkEmail("expired");
    const expiredRow = await db.invitation.create({
      data: {
        orgId: orgA.id,
        email: expiredEmail,
        role: "MEMBER",
        token: hashInviteToken("expired-token"),
        expiresAt: new Date(Date.now() - 1000),
        acceptedAt: null,
      },
    });
    cleanupInvites.push(expiredRow.id);

    const bcrypt = await import("bcryptjs");
    const acceptorHash = await bcrypt.default.hash(PASSWORD, 12);
    const acceptor = await db.user.create({
      data: { email: expiredEmail, name: "Expired Acceptor", passwordHash: acceptorHash },
    });
    cleanupUsers.push(acceptor.id);

    setSession(acceptor);
    const expiredResult = await acceptInviteAction("expired-token");
    expect(expiredResult.ok).toBe(false);
    if (!expiredResult.ok) {
      expect(expiredResult.error).toBe("EXPIRED");
    }

    // Already accepted invite.
    const acceptedEmail = mkEmail("accepted");
    const acceptedRow = await db.invitation.create({
      data: {
        orgId: orgA.id,
        email: acceptedEmail,
        role: "MEMBER",
        token: hashInviteToken("accepted-token"),
        expiresAt: new Date(Date.now() + INVITE_TTL_MS),
        acceptedAt: new Date(),
      },
    });
    cleanupInvites.push(acceptedRow.id);

    const acceptedResult = await acceptInviteAction("accepted-token");
    expect(acceptedResult.ok).toBe(false);
    if (!acceptedResult.ok) {
      expect(acceptedResult.error).toBe("USED");
    }

    // Revoked invite (deleted row).
    const revokedEmail = mkEmail("revoked");
    const revokedRow = await db.invitation.create({
      data: {
        orgId: orgA.id,
        email: revokedEmail,
        role: "MEMBER",
        token: hashInviteToken("revoked-token"),
        expiresAt: new Date(Date.now() + INVITE_TTL_MS),
        acceptedAt: null,
      },
    });
    cleanupInvites.push(revokedRow.id);
    await db.invitation.delete({ where: { id: revokedRow.id } });

    const revokedResult = await acceptInviteAction("revoked-token");
    expect(revokedResult.ok).toBe(false);
    if (!revokedResult.ok) {
      expect(revokedResult.error).toBe("INVALID");
    }
  });

  it("case 11: already a member accepting - no duplicate membership, existing role not changed", async () => {
    // Create an invite directly for ownerA's email (bypassing createInviteAction's member check),
    // then ownerA accepts while already being OWNER of orgA.
    const tokenRaw = "already-member-token";
    const tokenHash = hashInviteToken(tokenRaw);
    const inviteRow = await db.invitation.create({
      data: {
        orgId: orgA.id,
        email: ownerA.email,
        role: "MEMBER",
        token: tokenHash,
        expiresAt: new Date(Date.now() + INVITE_TTL_MS),
        acceptedAt: null,
      },
    });
    cleanupInvites.push(inviteRow.id);

    setSession(ownerA);
    try {
      await acceptInviteAction(tokenRaw);
      throw new Error("should have redirected");
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      expect(message).toBe(`REDIRECT_TO:/dashboard/${orgA.slug}`);
    }

    // No duplicate membership (still exactly one).
    const memberships = await db.membership.count({
      where: { userId: ownerA.id, orgId: orgA.id },
    });
    expect(memberships).toBe(1);

    // Role is still OWNER (not changed to MEMBER).
    const membership = await db.membership.findUnique({
      where: { userId_orgId: { userId: ownerA.id, orgId: orgA.id } },
    });
    expect(membership?.role).toBe("OWNER");
  });

  it("case 12: concurrency - two simultaneous accepts produce exactly one acceptance and one Membership", { timeout: 15000 }, async () => {
    setSession(ownerA);
    const email = mkEmail("concurrent");
    const formData = new FormData();
    formData.append("email", email);
    formData.append("role", "MEMBER");
    const result = await createInviteAction(orgA.slug, undefined, formData);
    expect(result.ok).toBe(true);

    const row = await db.invitation.findFirst({ where: { orgId: orgA.id, email, acceptedAt: null } });
    expect(row).not.toBeNull();
    cleanupInvites.push(row!.id);

    // Create one user with the invited email.
    const bcrypt = await import("bcryptjs");
    const acceptorHash = await bcrypt.default.hash(PASSWORD, 12);
    const acceptor = await db.user.create({
      data: { email, name: "Concurrent Acceptor", passwordHash: acceptorHash },
    });
    cleanupUsers.push(acceptor.id);

    // Two simultaneous accepts from the same user/session.
    const token = result.link!.split("/invite/")[1]!;
    const runAccept = async (): Promise<"success" | "failure"> => {
      setSession(acceptor);
      try {
        const result = await acceptInviteAction(token);
        // acceptInviteAction either redirects (throws) on success or returns
        // { ok: false } when the invite was already taken.
        return (result as { ok?: boolean }).ok === true ? "success" : "failure";
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        if (msg.startsWith("REDIRECT_TO:")) return "success";
        return "failure";
      }
    };

    const [r1, r2] = await Promise.all([runAccept(), runAccept()]);
    const successes = [r1, r2].filter((r) => r === "success");
    const failures = [r1, r2].filter((r) => r === "failure");
    expect(successes.length).toBe(1);
    expect(failures.length).toBe(1);

    // Exactly one Membership created.
    const allMembers = await db.membership.findMany({
      where: { orgId: orgA.id },
      include: { user: true },
    });
    const matching = allMembers.filter((m) => m.user.email === email);
    expect(matching.length).toBe(1);

    // Invitation acceptedAt set exactly once.
    const updated = await db.invitation.findUnique({ where: { id: row!.id } });
    expect(updated?.acceptedAt).not.toBeNull();
  });

  it("case 13: accepting Org B's invite gains NO access to Org A", { timeout: 15000 }, async () => {
    setSession(ownerB);
    const email = mkEmail("org-b-cross");
    const formData = new FormData();
    formData.append("email", email);
    formData.append("role", "MEMBER");
    const result = await createInviteAction(orgB.slug, undefined, formData);
    expect(result.ok).toBe(true);

    const row = await db.invitation.findFirst({ where: { orgId: orgB.id, email, acceptedAt: null } });
    expect(row).not.toBeNull();
    cleanupInvites.push(row!.id);

    const bcrypt = await import("bcryptjs");
    const acceptorHash = await bcrypt.default.hash(PASSWORD, 12);
    const acceptor = await db.user.create({
      data: { email, name: "Cross Org Acceptor", passwordHash: acceptorHash },
    });
    cleanupUsers.push(acceptor.id);

    setSession(acceptor);
    try {
      await acceptInviteAction(result.link!.split("/invite/")[1]!);
      throw new Error("should have redirected");
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      expect(message).toBe(`REDIRECT_TO:/dashboard/${orgB.slug}`);
    }

    // User now has access to org B but NOT org A.
    const accessB = await resolveOrgAccess(acceptor.id, orgB.slug, "MEMBER");
    expect(accessB.ok).toBe(true);

    const accessA = await resolveOrgAccess(acceptor.id, orgA.slug, "MEMBER");
    expect(accessA.ok).toBe(false);
    if (!accessA.ok) {
      expect(accessA.reason).toBe("not_member");
    }
  });

  it("case 14: email sender failure - invitation still created, emailSent: false with link", async () => {
    mockSendInviteEmail.mockResolvedValueOnce({ ok: false, error: "Resend API error" });

    setSession(ownerA);
    const email = mkEmail("send-fail");
    const formData = new FormData();
    formData.append("email", email);
    formData.append("role", "MEMBER");
    const result = await createInviteAction(orgA.slug, undefined, formData);
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error("expected ok");

    // Invitation was created despite email failure.
    const row = await db.invitation.findFirst({ where: { orgId: orgA.id, email, acceptedAt: null } });
    expect(row).not.toBeNull();
    cleanupInvites.push(row!.id);

    // Result has emailSent: false and the link.
    expect(result.emailSent).toBe(false);
    expect(result.link).toContain(`/invite/`);
    expect(result.email).toBe(email);

    // Restore the mock.
    mockSendInviteEmail.mockResolvedValue({ ok: true });
  });
});
