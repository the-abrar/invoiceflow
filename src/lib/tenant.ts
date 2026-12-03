// src/lib/tenant.ts
// Tenant guard + membership helpers for invoiceflow.
//
// SECURITY RULE (read first):
//   - 404 vs 403: a non-member gets 404 (never reveal the org exists).
//     A member whose role is too low gets 403 ("You don't have permission").
//     Unauthenticated users go to /login.
//   - Roles are ALWAYS read from the Membership row in the database on every
//     request, never from the JWT or a cookie.
//   - Every page and every server action calls the guard itself (requireOrg /
//     requirePermission / requireOrgAction). The layout check is NOT enough,
//     because Next.js layouts do not re-run on client-side navigation.
//   - The org id always comes from the guard result, never from form fields,
//     hidden inputs or URL params other than the slug.
//   - The last_org cookie is a hint only; it is never trusted for access.
//
// resolveOrgAccess is the ONE source of truth for membership checks. It has no
// Next.js imports so it can be unit-tested directly against the database.

import { cache } from "react";
import { getSessionUser } from "@/lib/session";
import { db } from "@/lib/db";
import { PERMISSIONS, type Permission } from "@/lib/permissions";
import { isValidSlugFormat } from "@/lib/slug";
import { notFound, redirect } from "next/navigation";

export interface OrgMembership {
  org: { id: string; name: string; slug: string };
  role: "OWNER" | "MEMBER";
}

export interface UserOrg {
  id: string;
  name: string;
  slug: string;
  role: "OWNER" | "MEMBER";
}

export type OrgPlan = string;

export interface OrgAccessSuccess {
  ok: true;
  org: {
    id: string;
    name: string;
    slug: string;
    isDemo: boolean;
    demoExpiresAt: Date | null;
    plan: OrgPlan;
    defaultCurrency: string;
  };
  role: "OWNER" | "MEMBER";
  userId: string;
}

export type OrgAccessDenied = { ok: false; reason: "not_member" } | { ok: false; reason: "forbidden" };

export type OrgAccess = OrgAccessSuccess | OrgAccessDenied;

// Thrown by requireOrg when a member's role is too low for the requested action.
// Caught by the layout/pages and rendered as the 403 UI. redirect()/notFuture()
// errors are NOT instances of this class, so a try/catch that re-throws
// anything that isn't a ForbiddenError never swallows redirect/notFound.
export class ForbiddenError extends Error {
  readonly name = "ForbiddenError";
  readonly digest = "invoiceflow:forbidden";
  constructor(readonly orgSlug: string) {
    super(`Forbidden: insufficient role for org ${orgSlug}`);
  }
}

export function isOrgAccessOk(access: OrgAccess): access is OrgAccessSuccess {
  return access.ok === true;
}

/**
 * Core membership check. Pure async function: Prisma only, no Next.js imports.
 *
 * Validates the slug format first (invalid -> not_member, no org data
 * returned). Queries Membership with BOTH userId and org slug in a single
 * query, selecting only the fields needed. Returns org data only when the
 * membership exists and the role meets minRole.
 */
export async function resolveOrgAccess(
  userId: string,
  slug: string,
  minRole: "MEMBER" | "OWNER" = "MEMBER"
): Promise<OrgAccess> {
  if (!isValidSlugFormat(slug)) {
    return { ok: false, reason: "not_member" };
  }

  const membership = await db.membership.findFirst({
    where: { userId, org: { slug } },
    select: {
      id: true,
      role: true,
      org: {
        select: {
          id: true,
          name: true,
          slug: true,
          isDemo: true,
          demoExpiresAt: true,
          plan: true,
          defaultCurrency: true,
        },
      },
    },
  });

  if (!membership || !membership.org) {
    return { ok: false, reason: "not_member" };
  }

  const role = membership.role as "OWNER" | "MEMBER";
  if (role === "MEMBER" && minRole === "OWNER") {
    return { ok: false, reason: "forbidden" };
  }

  return {
    ok: true,
    userId,
    role,
    org: {
      id: membership.org.id,
      name: membership.org.name,
      slug: membership.org.slug,
      isDemo: membership.org.isDemo,
      demoExpiresAt: membership.org.demoExpiresAt,
      plan: String(membership.org.plan),
      defaultCurrency: membership.org.defaultCurrency,
    },
  };
}

const cachedResolveOrgAccess = cache(resolveOrgAccess);

/**
 * Guard for server components, pages and layouts.
 * - No session -> redirect("/login") (throws, not caught by try/catch here).
 * - not_member -> notFound() (throws).
 * - forbidden -> throws ForbiddenError.
 * Wrapped with React.cache() keyed by (userId, slug, minRole) so the layout
 * and the page in the same request hit the database once.
 */
export async function requireOrg(
  slug: string,
  minRole: "MEMBER" | "OWNER" = "MEMBER"
): Promise<OrgAccessSuccess> {
  const sessionState = await getSessionUser();
  if (sessionState.kind !== "authenticated") {
    redirect("/api/auth/clear-session");
  }

  const access = await cachedResolveOrgAccess(sessionState.user.id, slug, minRole);
  if (!access.ok) {
    if (access.reason === "not_member") {
      notFound();
    }
    throw new ForbiddenError(slug);
  }
  return access;
}

/**
 * Convenience wrapper: resolves the permission's minimum role and calls
 * requireOrg. Throws ForbiddenError when the role is too low.
 */
export async function requirePermission(
  slug: string,
  permission: Permission
): Promise<OrgAccessSuccess> {
  return requireOrg(slug, PERMISSIONS[permission]);
}

/**
 * Guard for server actions. Never throws: returns a result object so the
 * action can render a friendly form error.
 * - { ok: true, ctx } -> caller proceeds; org id from ctx.org.id only.
 * - { ok: false, error: "UNAUTHENTICATED" | "NOT_FOUND" | "FORBIDDEN" }
 */
export type OrgActionResult =
  | { ok: true; ctx: OrgAccessSuccess }
  | { ok: false; error: "UNAUTHENTICATED" | "NOT_FOUND" | "FORBIDDEN" };

export async function requireOrgAction(
  slug: string,
  permission: Permission
): Promise<OrgActionResult> {
  const sessionState = await getSessionUser();
  if (sessionState.kind !== "authenticated") {
    return { ok: false, error: "UNAUTHENTICATED" };
  }

  const minRole = PERMISSIONS[permission];
  const access = await resolveOrgAccess(sessionState.user.id, slug, minRole);
  if (!access.ok) {
    return {
      ok: false,
      error: access.reason === "not_member" ? "NOT_FOUND" : "FORBIDDEN",
    };
  }
  return { ok: true, ctx: access };
}

/**
 * Guard that returns a result instead of throwing, for layouts and pages that
 * want to render the 403 UI themselves instead of letting the error propagate.
 * redirect()/notFound are re-thrown and never swallowed.
 */
export type PageGuard =
  | { ok: true; ctx: OrgAccessSuccess }
  | { ok: false; forbidden: true; orgSlug: string };

export async function requireOrgPage(
  slug: string,
  minRole: "MEMBER" | "OWNER" = "MEMBER"
): Promise<PageGuard> {
  try {
    const ctx = await requireOrg(slug, minRole);
    return { ok: true, ctx };
  } catch (error) {
    if (error instanceof ForbiddenError) {
      return { ok: false, forbidden: true, orgSlug: error.orgSlug };
    }
    throw error;
  }
}

/**
 * Legacy helper kept for callers that only need membership existence.
 * Reimplemented on top of resolveOrgAccess (one source of truth).
 * Returns null for non-members; role too low also yields null here since it
 * has no minRole parameter (defaults to MEMBER).
 */
export async function getOrgMembership(userId: string, slug: string): Promise<OrgMembership | null> {
  const access = await resolveOrgAccess(userId, slug, "MEMBER");
  if (!access.ok) {
    return null;
  }
  return {
    org: { id: access.org.id, name: access.org.name, slug: access.org.slug },
    role: access.role,
  };
}

export async function getUserOrgs(userId: string): Promise<UserOrg[]> {
  const memberships = await db.membership.findMany({
    where: { userId },
    include: { org: true },
    orderBy: [{ org: { name: "asc" } }],
  });

  return memberships.map((m) => ({
    id: m.org.id,
    name: m.org.name,
    slug: m.org.slug,
    role: m.role as "OWNER" | "MEMBER",
  }));
}
