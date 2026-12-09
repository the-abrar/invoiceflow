"use server";

// src/app/demo/actions.ts
// Public server actions for the one-click demo workspace. No session is
// required. All demo-safety rules are enforced server-side.
import { redirect } from "next/navigation";
import { headers } from "next/headers";
import { randomBytes } from "crypto";

import { signIn, signOut } from "@/lib/auth";
import { db } from "@/lib/db";
import { getEnv } from "@/lib/env";
import { buildDemoData, type Tx } from "@/lib/demo-data";
import { getSessionUser } from "@/lib/session";
import { windowedRateLimit } from "@/lib/rate-limiter";
import { isDemoOrg } from "@/lib/demo-safety";

const DEMO_WINDOW_MS = 60 * 60 * 1000;
const PER_IP_LIMIT = 3;
const GLOBAL_LIMIT = 60;
const PURGE_LIMIT_PER_RUN = 50;

const DEMO_ORG_NAME = "Acme Demo Corp";

async function getIp(): Promise<string | null> {
  const headerList = await headers();
  return headerList.get("x-forwarded-for")?.split(",")[0]?.trim() ?? headerList.get("x-real-ip") ?? null;
}

type DemoResult =
  | { ok: true; orgSlug: string }
  | { ok: false; error: "NOT_FOUND" | "RATE_LIMITED" | "DEMO_BUSY" | "SIGN_IN_FAILED"; message?: string };

/**
 * Start (or re-seed) the dedicated demo workspace and end the visitor inside
 * it.
 *
 * Logged out: a fresh demo user + demo organisation are created, the visitor
 * is signed in with a temporary session, and they are redirected to the demo
 * dashboard.
 *
 * Logged in to a real account: the visitor is added as OWNER of a dedicated
 * `isDemo: true` organisation and redirected to its dashboard, keeping their
 * real session intact.
 */
export async function startDemoAction(): Promise<DemoResult> {
  const env = getEnv();
  if (env.DEMO_ENABLED !== "true") {
    return { ok: false, error: "NOT_FOUND" };
  }

  // Creation-rate protection. Checked before the session branch so logged-in
  // visitors cannot bypass it either.
  const ip = await getIp();
  const ipLimit = windowedRateLimit(`demo:ip:${ip ?? "unknown"}`, PER_IP_LIMIT, DEMO_WINDOW_MS);
  if (!ipLimit.allowed) {
    return { ok: false, error: "RATE_LIMITED", message: "Demo is busy, try again in a few minutes." };
  }
  const globalLimit = windowedRateLimit(`demo:global`, GLOBAL_LIMIT, DEMO_WINDOW_MS);
  if (!globalLimit.allowed) {
    return { ok: false, error: "RATE_LIMITED", message: "Demo is busy, try again in a few minutes." };
  }

  const now = new Date();

  // Active-demo cap: purge expired demos first, then enforce the cap.
  await purgeExpiredDemos(now, PURGE_LIMIT_PER_RUN);
  const activeDemoCount = await db.organization.count({ where: { isDemo: true } });
  const maxActive = Number(env.DEMO_MAX_ACTIVE ?? 30);
  if (activeDemoCount >= maxActive) {
    return { ok: false, error: "DEMO_BUSY", message: "Demo is busy, try again in a few minutes." };
  }

  const sessionState = await getSessionUser();
  const loggedInUserId = sessionState.kind === "authenticated" ? sessionState.user.id : null;

  // Random credentials, never logged and never returned.
  const randomSuffix = randomBytesHex(6);
  const orgSlug = `demo-${randomSuffix}`;
  const email = `demo-${randomSuffix}@demo.invalid`;
  const password = randomBytes(32).toString("base64url");
  const bcryptModule = await import("bcryptjs");
  const bcrypt = bcryptModule.default;
  const passwordHash = await bcrypt.hash(password, 12);

  const ttlHours = Number(env.DEMO_TTL_HOURS ?? 24);
  const demoExpiresAt = new Date(Date.now() + ttlHours * 60 * 60 * 1000);

  let orgId: string;
  let ownerUserId: string;

  await db.$transaction(async (tx) => {
    const org = await tx.organization.create({
      data: {
        name: DEMO_ORG_NAME,
        slug: orgSlug,
        plan: "PRO",
        defaultCurrency: "GBP",
        isDemo: true,
        demoExpiresAt,
        legalName: "Acme Demo Corp",
        address: "123 Example Street, London",
        vatNumber: "GB12345678",
        contactEmail: "billing@acme.example.com",
        phone: "+44 20 7946 0958",
      },
    });
    orgId = org.id;

    if (loggedInUserId) {
      // Keep the visitor's real session; just add them to the demo workspace.
      ownerUserId = loggedInUserId;
      await tx.membership.create({
        data: { userId: loggedInUserId, orgId: org.id, role: "OWNER" },
      });
    } else {
      const user = await tx.user.create({
        data: { email, name: "Demo User", passwordHash, isDemo: true },
      });
      ownerUserId = user.id;
      await tx.membership.create({ data: { userId: user.id, orgId: org.id, role: "OWNER" } });
    }

    await seedDemoWorkspace(tx, { orgId, ownerUserId, now, seed: randomSuffix });
  }, { timeout: 60000 });

  if (!loggedInUserId) {
    // Sign in through the normal Auth.js Credentials flow (password never logged).
    const result = (await signIn("credentials", {
      email,
      password,
      callbackUrl: `/dashboard/${orgSlug}`,
    })) as { ok: boolean; url?: string; error?: string };
    if (!result.ok) {
      return { ok: false, error: "SIGN_IN_FAILED" };
    }
    redirect(result.url ?? `/dashboard/${orgSlug}`);
  }
  redirect(`/dashboard/${orgSlug}`);
}

/**
 * Idempotent full-data seeding for one demo org. Wipes existing demo data for
 * the org (clients, invoices, items, events, invitations, usage) while keeping
 * the owner membership and owner user intact, then builds a fresh, fully
 * populated demo workspace.
 */
export async function seedDemoWorkspace(
  tx: Tx,
  { orgId, ownerUserId, now, seed }: { orgId: string; ownerUserId: string; now: Date; seed: string },
): Promise<void> {
  // Remove stale demo data for this org (FK order).
  await tx.stripeEvent.deleteMany({ where: { orgId } });
  await tx.invoiceEvent.deleteMany({ where: { orgId } });
  await tx.invoiceItem.deleteMany({ where: { invoice: { orgId } } });
  await tx.invoice.deleteMany({ where: { orgId } });
  await tx.client.deleteMany({ where: { orgId } });
  await tx.invitation.deleteMany({ where: { orgId } });
  await tx.usageCounter.deleteMany({ where: { orgId } });

  // Remove old demo teammates (isDemo users whose only membership was this org).
  const teammateMemberships = await tx.membership.findMany({
    where: { orgId, role: "MEMBER" },
    select: { userId: true },
  });
  const teammateUserIds = teammateMemberships.map((m) => m.userId);
  await tx.membership.deleteMany({ where: { orgId, role: "MEMBER" } });
  await tx.user.deleteMany({
    where: { id: { in: teammateUserIds }, isDemo: true },
  });

  await buildDemoData(tx, { orgId, userId: ownerUserId, now, seed });
}

// Opportunistic purge of expired demo orgs (used at the start of each demo
// start and by `npm run dev:purge-demos`). Never touches non-demo data.
export async function purgeExpiredDemos(now: Date, limit: number): Promise<number> {
  const expiredOrgs = await db.organization.findMany({
    where: { isDemo: true, demoExpiresAt: { lt: now } },
    take: limit,
    select: { id: true },
  });
  if (expiredOrgs.length === 0) return 0;
  const expiredOrgIds = expiredOrgs.map((o) => o.id);

  // Demo-only users: isDemo users whose remaining memberships (after removing
  // the expired demo orgs) are empty.
  const demoUsers = await db.user.findMany({ where: { isDemo: true }, select: { id: true } });
  const memberships = await db.membership.findMany({
    where: { userId: { in: demoUsers.map((u) => u.id) } },
    select: { userId: true, orgId: true },
  });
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
  const expiredOrgSet = new Set(expiredOrgIds);
  for (const u of demoUsers) {
    const orgsOfUser = membershipsByUser.get(u.id) ?? new Set();
    const remaining = [...orgsOfUser].filter((oid) => !expiredOrgSet.has(oid));
    if (remaining.length === 0) {
      userIdsToDelete.push(u.id);
    }
  }

  // FK order: StripeEvent, invoice events/items, invoices, clients, invitations,
  // usage counters, memberships (via org cascade), orgs, then users.
  await db.stripeEvent.deleteMany({ where: { orgId: { in: expiredOrgIds } } });
  await db.organization.deleteMany({ where: { id: { in: expiredOrgIds }, isDemo: true } });
  await db.user.deleteMany({ where: { id: { in: userIdsToDelete }, isDemo: true } });
  return expiredOrgs.length;
}

export async function resetDemoAction(orgSlug: string): Promise<{ ok: true } | { ok: false; error: string; message?: string }> {
  const { requireOrgAction } = await import("@/lib/tenant");
  const guard = await requireOrgAction(orgSlug, "invoice:write");
  if (!guard.ok) {
    return { ok: false, error: guard.error, message: "Organization not found or access denied." };
  }
  const ctx = guard.ctx;
  if (!isDemoOrg(ctx.org)) {
    return { ok: false, error: "NOT_FOUND", message: "Organization not found." };
  }
  if (ctx.role !== "OWNER") {
    return { ok: false, error: "FORBIDDEN", message: "Only the demo owner can reset demo data." };
  }

  const orgId = ctx.org.id;
  const ownerUserId = ctx.userId;
  const now = new Date();

  await db.$transaction(async (tx) => {
    await seedDemoWorkspace(tx, { orgId, ownerUserId, now, seed: randomBytesHex(6) + "-reset" });
  }, { timeout: 60000 });

  return { ok: true };
}

function randomBytesHex(n: number): string {
  return randomBytes(n).toString("hex");
}

export async function resetDemoFormAction(formData: FormData): Promise<void> {
  const orgSlug = formData.get("orgSlug") as string;
  await resetDemoAction(orgSlug);
}

/**
 * Leave the demo workspace. A demo-only account is signed out and sent to
 * /register; a real account is sent back to its real organisation (or the
 * dashboard, which handles org selection).
 */
export async function exitDemoAction(): Promise<never> {
  const sessionState = await getSessionUser();
  if (sessionState.kind !== "authenticated") {
    redirect("/register");
  }

  const userId = sessionState.user.id;

  const user = await db.user.findUnique({
    where: { id: userId },
    select: { isDemo: true },
  });

  // A demo-only account: clear the session and send the visitor to register.
  if (user?.isDemo === true) {
    await signOut({ redirectTo: "/register" });
    redirect("/register");
  }

  // A real account: leave the demo workspace and return to the user's real org.
  const membership = await db.membership.findFirst({
    where: { userId, org: { isDemo: false } },
    select: { org: { select: { slug: true } } },
    orderBy: { org: { name: "asc" } },
  });
  if (membership?.org.slug) {
    redirect(`/dashboard/${membership.org.slug}`);
  }
  redirect("/dashboard");
}

export async function exitDemoFormAction(): Promise<void> {
  await exitDemoAction();
}

export async function startDemoFormAction(_formData: FormData): Promise<void> {
  void _formData;
  await startDemoAction();
}
