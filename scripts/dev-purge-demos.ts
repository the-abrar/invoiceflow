// scripts/dev-purge-demos.ts
// Dev-only helper: deletes expired demo workspaces.
//
// Usage:
//   npm run dev:purge-demos            (dry-run: lists expired demo orgs)
//   npm run dev:purge-demos -- --yes   (actually delete expired demo orgs)
//
// Safety:
//   - Refuses to run when NODE_ENV === "production".
//   - Refuses to run against an unverified DATABASE_URL host.
//   - Deletes ONLY demo orgs (isDemo = true) whose demoExpiresAt is in the past,
//     plus demo-flagged users that have no remaining memberships.
//   - Never touches non-demo orgs or users.
//
// Selects demo orgs with demoExpiresAt < now (limited to 50 per run).
//
// Requires --yes to actually delete; otherwise prints a dry-run.
//
// Prints counts only; never prints secrets or connection strings.
import { db } from "@/lib/db";
import { selectExpiredDemos } from "@/lib/demo-data";

const LOCAL_HOSTS = ["localhost", "127.0.0.1", "0.0.0.0"];
const ALLOWED_HOST_SUFFIXES = [".neon.tech"];
const PURGE_LIMIT_PER_RUN = 50;

function fail(message: string): never {
  console.error(`dev-purge-demos: ${message}`);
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

  const now = new Date();

  // Load candidate rows for the pure selection logic (unit-tested separately).
  const orgs = await db.organization.findMany({
    where: { isDemo: true },
    select: { id: true, isDemo: true, demoExpiresAt: true },
    take: PURGE_LIMIT_PER_RUN,
  });
  const users = await db.user.findMany({
    where: { isDemo: true },
    select: { id: true, isDemo: true },
  });
  const memberships = await db.membership.findMany({
    where: { userId: { in: users.map((u) => u.id) } },
    select: { userId: true, orgId: true },
  });

  const { orgIds, userIds } = selectExpiredDemos(
    orgs as { id: string; isDemo: boolean; demoExpiresAt: Date | null }[],
    users as { id: string; isDemo: boolean }[],
    memberships as { userId: string; orgId: string }[],
    now,
  );

  if (orgIds.length === 0 && userIds.length === 0) {
    console.log("dev-purge-demos: no expired demo workspaces");
    return;
  }

  if (!yes) {
    console.log("dry-run: dev-purge-demos would delete:");
    console.log(`  expired demo organizations: ${orgIds.length}`);
    console.log(`  demo-only users with no remaining memberships: ${userIds.length}`);
    console.log("Run with --yes to delete.");
    return;
  }

  // FK order: StripeEvent, then organizations (cascade removes memberships,
  // invitations, clients, invoices + items + events, usage counters), then users.
  await db.stripeEvent.deleteMany({ where: { orgId: { in: orgIds } } });
  await db.organization.deleteMany({ where: { id: { in: orgIds }, isDemo: true } });
  await db.user.deleteMany({ where: { id: { in: userIds }, isDemo: true } });

  console.log(
    `dev-purge-demos: deleted ${orgIds.length} expired demo organization(s) and ${userIds.length} demo-only user(s)`,
  );
}

if (import.meta.main) {
  main().catch((error) => {
    console.error(
      `dev-purge-demos: ${error instanceof Error ? error.message : String(error)}`,
    );
    process.exit(1);
  });
}
