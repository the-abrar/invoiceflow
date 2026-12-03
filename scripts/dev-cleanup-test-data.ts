// scripts/dev-cleanup-test-data.ts
// Dev-only helper: removes test data created by `dev:seed-*` scripts and
// manual test accounts.
//
// Usage:
//   npm run dev:cleanup              (dry-run: prints what would be deleted)
//   npm run dev:cleanup -- --yes     (actually delete)
//
// Safety:
//   - Refuses to run when NODE_ENV === "production".
//   - Refuses to run against a DATABASE_URL host we cannot verify as dev
//     (only localhost/127.0.0.1 and *.neon.tech are allowed).
//   - Requires --yes to actually delete; otherwise prints a dry-run.
//   - Prints counts only; never prints secrets or connection strings.
//
// Selects users whose email matches ^test[0-9a-z._-]*@example\.com$
// (case-insensitive). Deletes an organization ONLY if ALL its members are
// such test users; otherwise removes only the test memberships from that org
// and reports it. Deletes in FK-safe order and prints counts only.

import { db } from "@/lib/db";
import { isTestEmail } from "@/lib/test-email";
import { selectExpiredDemos } from "@/lib/demo-data";

const LOCAL_HOSTS = ["localhost", "127.0.0.1", "0.0.0.0"];
const ALLOWED_HOST_SUFFIXES = [".neon.tech"];

function fail(message: string): never {
  console.error(`dev-cleanup-test-data: ${message}`);
  process.exit(1);
}

async function main(): Promise<void> {
  if (process.env.NODE_ENV === "production") {
    fail("refusing to run in production (NODE_ENV=production)");
  }

  const yes = process.argv.includes("--yes");

  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    fail("DATABASE_URL is not set");
  }

  let host: string;
  try {
    host = new URL(databaseUrl).hostname;
  } catch {
    fail("DATABASE_URL is not a valid URL");
  }

  const isLocal = LOCAL_HOSTS.includes(host);
  const isNeon = ALLOWED_HOST_SUFFIXES.some((suffix) => host.endsWith(suffix));
  if (!isLocal && !isNeon) {
    fail(`refusing to run against unverified database host: ${host}`);
  }

  // Test users: email matches the test pattern (case-insensitive).
  const allUsers = await db.user.findMany({
    select: { id: true, email: true },
  });
  const testUsers = allUsers.filter((u) => isTestEmail(u.email));
  const testUserIds = new Set(testUsers.map((u) => u.id));

  if (testUsers.length === 0) {
    console.log("dev-cleanup-test-data: no test users found");
    return;
  }

  // Memberships held by test users.
  const testMemberships = await db.membership.findMany({
    where: { userId: { in: [...testUserIds] } },
    include: { org: { select: { id: true, name: true, slug: true } } },
  });

  const orgIdsInvolved = [...new Set(testMemberships.map((m) => m.orgId))];
  if (orgIdsInvolved.length === 0) {
    console.log(`dev-cleanup-test-data: ${testUsers.length} test user(s) with no memberships`);
    if (yes) {
      const deleted = await db.user.deleteMany({
        where: { id: { in: [...testUserIds] } },
      });
      console.log(`dev-cleanup-test-data: deleted ${deleted.count} test user(s)`);
    } else {
      console.log(`dry-run: would delete ${testUsers.length} test user(s)`);
    }
    return;
  }

  // All memberships in the involved orgs, to decide full vs partial deletion.
  const allOrgMemberships = await db.membership.findMany({
    where: { orgId: { in: orgIdsInvolved } },
    include: { org: { select: { id: true, name: true, slug: true } } },
  });

  const orgById = new Map<string, { id: string; name: string; slug: string }>();
  for (const m of allOrgMemberships) {
    if (m.org && !orgById.has(m.org.id)) {
      orgById.set(m.org.id, m.org);
    }
  }

  const fullDeleteOrgIds: string[] = [];
  const partialOrgs: { orgId: string; orgName: string; removed: number }[] = [];

  for (const orgId of orgIdsInvolved) {
    const members = allOrgMemberships.filter((m) => m.orgId === orgId);
    const allTest = members.every((m) => testUserIds.has(m.userId));
    const org = orgById.get(orgId)!;
    if (allTest) {
      fullDeleteOrgIds.push(orgId);
    } else {
      partialOrgs.push({ orgId, orgName: org.name, removed: members.filter((m) => testUserIds.has(m.userId)).length });
    }
  }

  // Counts for the report (full-delete orgs only).
  const orgRows = await db.organization.findMany({
    where: { id: { in: fullDeleteOrgIds } },
    select: { id: true },
  });
  const fullOrgIdSet = new Set(orgRows.map((o) => o.id));

  let clientCount = 0;
  let invoiceCount = 0;
  let itemCount = 0;
  let eventCount = 0;
  let invitationCount = 0;
  let counterCount = 0;
  let stripeEventCount = 0;
  let membershipCount = 0;

  if (fullOrgIdSet.size > 0) {
    clientCount = (await db.client.count({ where: { orgId: { in: [...fullOrgIdSet] } } })) as number;
    invoiceCount = (await db.invoice.count({ where: { orgId: { in: [...fullOrgIdSet] } } })) as number;
    itemCount = (await db.invoiceItem.count({ where: { invoice: { orgId: { in: [...fullOrgIdSet] } } } })) as number;
    eventCount = (await db.invoiceEvent.count({ where: { orgId: { in: [...fullOrgIdSet] } } })) as number;
    invitationCount = (await db.invitation.count({ where: { orgId: { in: [...fullOrgIdSet] } } })) as number;
    counterCount = (await db.usageCounter.count({ where: { orgId: { in: [...fullOrgIdSet] } } })) as number;
    stripeEventCount = (await db.stripeEvent.count({ where: { orgId: { in: [...fullOrgIdSet] } } })) as number;
    membershipCount = (await db.membership.count({ where: { orgId: { in: [...fullOrgIdSet] } } })) as number;
  }

  const partialMembershipCount = partialOrgs.reduce((sum, o) => sum + o.removed, 0);

  if (!yes) {
    console.log("dry-run: dev-cleanup-test-data would delete:");
    console.log(`  test users: ${testUsers.length}`);
    console.log(`  organizations (all-test): ${fullOrgIdSet.size}`);
    console.log(`    invoices: ${invoiceCount}`);
    console.log(`    invoice items: ${itemCount}`);
    console.log(`    invoice events: ${eventCount}`);
    console.log(`    clients: ${clientCount}`);
    console.log(`    invitations: ${invitationCount}`);
    console.log(`    usage counters: ${counterCount}`);
    console.log(`    stripe events: ${stripeEventCount}`);
    console.log(`    memberships: ${membershipCount}`);
    console.log(`  organizations (partial, test memberships removed only): ${partialOrgs.length}`);
    console.log(`    memberships removed: ${partialMembershipCount}`);
    console.log("Run with --yes to delete.");
    return;
  }

  // Perform deletions in FK-safe order.
  const invoiceIdsInFullOrgs = (
    await db.invoice.findMany({
      where: { orgId: { in: [...fullOrgIdSet] } },
      select: { id: true },
    })
  ).map((i) => i.id);

  await db.invoiceItem.deleteMany({
    where: { invoiceId: { in: invoiceIdsInFullOrgs } },
  });
  await db.invoiceEvent.deleteMany({ where: { orgId: { in: [...fullOrgIdSet] } } });
  await db.invoice.deleteMany({ where: { orgId: { in: [...fullOrgIdSet] } } });
  await db.client.deleteMany({ where: { orgId: { in: [...fullOrgIdSet] } } });
  await db.invitation.deleteMany({ where: { orgId: { in: [...fullOrgIdSet] } } });
  await db.usageCounter.deleteMany({ where: { orgId: { in: [...fullOrgIdSet] } } });
  await db.stripeEvent.deleteMany({ where: { orgId: { in: [...fullOrgIdSet] } } });
  await db.membership.deleteMany({ where: { orgId: { in: [...fullOrgIdSet] } } });
  await db.organization.deleteMany({ where: { id: { in: [...fullOrgIdSet] } } });

  // Remove test memberships from partial orgs.
  const partialOrgIds = partialOrgs.map((o) => o.orgId);
  if (partialOrgIds.length > 0) {
    await db.membership.deleteMany({
      where: { orgId: { in: partialOrgIds }, userId: { in: [...testUserIds] } },
    });
  }

  // Delete test users that no longer have any membership.
  const remainingMemberships = await db.membership.findMany({
    where: { userId: { in: [...testUserIds] } },
    select: { userId: true },
  });
  const remainingUserIds = new Set(remainingMemberships.map((m) => m.userId));
  const deletableUserIds = [...testUserIds].filter((id) => !remainingUserIds.has(id));
  let deletedUserCount = 0;
  if (deletableUserIds.length > 0) {
    const result = await db.user.deleteMany({ where: { id: { in: deletableUserIds } } });
    deletedUserCount = result.count;
  }

  console.log(
    `dev-cleanup-test-data: deleted ${fullOrgIdSet.size} organization(s) (` +
      `invoices ${invoiceCount}, items ${itemCount}, events ${eventCount}, ` +
      `clients ${clientCount}, invitations ${invitationCount}, counters ${counterCount}, stripe events ${stripeEventCount}, memberships ${membershipCount}), ` +
      `removed test memberships from ${partialOrgs.length} organization(s) (${partialMembershipCount} memberships), ` +
      `deleted ${deletedUserCount} test user(s)`,
  );

  // Optional: also purge expired demo workspaces (only with --include-demo).
  if (process.argv.includes("--include-demo")) {
    const demoNow = new Date();
    const demoOrgs = await db.organization.findMany({
      where: { isDemo: true },
      select: { id: true, isDemo: true, demoExpiresAt: true },
    });
    const demoUsers = await db.user.findMany({
      where: { isDemo: true },
      select: { id: true, isDemo: true },
    });
    const demoMemberships = await db.membership.findMany({
      where: { userId: { in: demoUsers.map((u) => u.id) } },
      select: { userId: true, orgId: true },
    });
    const { orgIds: demoOrgIds, userIds: demoUserIds } = selectExpiredDemos(
      demoOrgs as { id: string; isDemo: boolean; demoExpiresAt: Date | null }[],
      demoUsers as { id: string; isDemo: boolean }[],
      demoMemberships as { userId: string; orgId: string }[],
      demoNow,
    );
    if (demoOrgIds.length > 0 || demoUserIds.length > 0) {
      if (yes) {
        await db.stripeEvent.deleteMany({ where: { orgId: { in: demoOrgIds } } });
        await db.organization.deleteMany({
          where: { id: { in: demoOrgIds }, isDemo: true },
        });
        await db.user.deleteMany({ where: { id: { in: demoUserIds }, isDemo: true } });
      }
      console.log(
        `dev-cleanup-test-data (demo): ${demoOrgIds.length} expired demo org(s), ${demoUserIds.length} demo-only user(s)${yes ? "" : " (dry-run)"}`,
      );
    } else {
      console.log("dev-cleanup-test-data (demo): no expired demo workspaces");
    }
  }
}

if (import.meta.main) {
  main().catch((error) => {
    console.error(
      `dev-cleanup-test-data: ${error instanceof Error ? error.message : String(error)}`,
    );
    process.exit(1);
  });
}
