// scripts/dev-set-plan.ts
// Dev-only helper: sets an organization's plan directly (FREE or PRO) so you
// can test plan limits and the Pro state before Stripe webhooks exist (Day 11).
//
// Usage:
//   npm run dev:set-plan -- <orgSlug> <FREE|PRO>
//
// Safety:
//   - Refuses to run when NODE_ENV === "production".
//   - Refuses to run against a DATABASE_URL host we cannot verify as dev
//     (only localhost/127.0.0.1 and *.neon.tech are allowed).
//   - Prints only a short line; never prints secrets or connection strings.
//
// NOTE: This is a dev tool. Real plan changes come from Stripe webhooks on Day
// 11 (signature verified). Do not use this in production.

import { db } from "@/lib/db";

const LOCAL_HOSTS = ["localhost", "127.0.0.1", "0.0.0.0"];
const ALLOWED_HOST_SUFFIXES = [".neon.tech"];

function fail(message: string): never {
  console.error(`dev-set-plan: ${message}`);
  process.exit(1);
}

async function main(): Promise<void> {
  if (process.env.NODE_ENV === "production") {
    fail("refusing to run in production (NODE_ENV=production)");
  }

  const [orgSlug, plan] = process.argv.slice(2);
  if (!orgSlug || !plan) {
    fail('Usage: npx tsx scripts/dev-set-plan.ts <orgSlug> <FREE|PRO>');
  }
  if (plan !== "FREE" && plan !== "PRO") {
    fail("plan must be FREE or PRO");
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

  const org = await db.organization.findUnique({
    where: { slug: orgSlug },
    select: { id: true, name: true, slug: true, plan: true },
  });
  if (!org) {
    fail(`no organization found with slug ${orgSlug}`);
  }

  await db.organization.update({
    where: { id: org.id },
    data: { plan },
  });

  console.log(`dev-set-plan: org "${org.name}" (${org.slug}) is now ${plan}`);
}

main().catch((error) => {
  console.error(`dev-set-plan: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
});
