// src/lib/tenant.ts
// TODO Day 4: requireOrg(slug, minRole?) full guard with RBAC + isolation tests.
// Day 3: minimal tenant helpers for org membership lookups.

import { db } from "@/lib/db";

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

export async function getOrgMembership(
  userId: string,
  slug: string
): Promise<OrgMembership | null> {
  const membership = await db.membership.findFirst({
    where: { userId, org: { slug } },
    include: { org: true },
  });

  if (!membership || !membership.org) {
    return null;
  }

  return {
    org: { id: membership.org.id, name: membership.org.name, slug: membership.org.slug },
    role: membership.role as "OWNER" | "MEMBER",
  };
}

export function requireOrg(_slug: string, _minRole?: "OWNER" | "MEMBER") {
  throw new Error("requireOrg not implemented -- Day 4");
}
