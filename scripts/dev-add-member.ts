// scripts/dev-add-member.ts
// Dev-only helper: create or update a user's Membership in an organization.
// Invites are a Day 5 feature; this script lets you test RBAC without them.
//
// Usage:
//   npm run dev:add-member -- <email> <orgSlug> <MEMBER|OWNER>
//
// Safety:
//   - Refuses to run when NODE_ENV === "production".
//   - Refuses to run against a DATABASE_URL host we cannot verify as dev
//     (only localhost/127.0.0.1 and *.neon.tech are allowed).
//   - Prints only what it did; never prints secrets or connection strings.

import { db } from "@/lib/db";

const LOCAL_HOSTS = ["localhost", "127.0.0.1", "0.0.0.0"];
const ALLOWED_HOST_SUFFIXES = [".neon.tech"];

function fail(message: string): never {
  console.error(`dev-add-member: ${message}`);
  process.exit(1);
}

async function main(): Promise<void> {
  if (process.env.NODE_ENV === "production") {
    fail("refusing to run in production (NODE_ENV=production)");
  }

  const [email, orgSlug, role] = process.argv.slice(2);
  if (!email || !orgSlug || !role) {
    fail('Usage: npx tsx scripts/dev-add-member.ts <email> <orgSlug> <MEMBER|OWNER>');
  }
  if (role !== "MEMBER" && role !== "OWNER") {
    fail("role must be MEMBER or OWNER");
  }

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

  const user = await db.user.findUnique({
    where: { email: email.toLowerCase() },
    select: { id: true, email: true },
  });
  if (!user) {
    fail(`no user found with email ${email} (register first)`);
  }

  const org = await db.organization.findUnique({
    where: { slug: orgSlug },
    select: { id: true, name: true, slug: true },
  });
  if (!org) {
    fail(`no organization found with slug ${orgSlug}`);
  }

  await db.membership.upsert({
    where: { userId_orgId: { userId: user.id, orgId: org.id } },
    update: { role },
    create: { userId: user.id, orgId: org.id, role },
  });

  console.log(
    `dev-add-member: ${user.email} is now ${role} in org "${org.name}" (${org.slug})`,
  );
}

main().catch((error) => {
  console.error(`dev-add-member: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
});
