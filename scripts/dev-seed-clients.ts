// scripts/dev-seed-clients.ts
// Dev-only helper: creates fake clients in an organization so you can test
// clients list, search and pagination locally.
//
// Usage:
//   npm run dev:seed-clients -- <orgSlug> <count>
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
  console.error(`dev-seed-clients: ${message}`);
  process.exit(1);
}

async function main(): Promise<void> {
  if (process.env.NODE_ENV === "production") {
    fail("refusing to run in production (NODE_ENV=production)");
  }

  const [orgSlug, countArg] = process.argv.slice(2);
  if (!orgSlug || !countArg) {
    fail('Usage: npx tsx scripts/dev-seed-clients.ts <orgSlug> <count>');
  }
  const count = Number.parseInt(countArg, 10);
  if (!Number.isFinite(count) || count < 1 || count > 1000) {
    fail("count must be an integer between 1 and 1000");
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
    select: { id: true, name: true, slug: true },
  });
  if (!org) {
    fail(`no organization found with slug ${orgSlug}`);
  }

  const suffix = `${Date.now()}-${Math.floor(Math.random() * 10000)}`;
  const created: string[] = [];
  for (let i = 1; i <= count; i++) {
    const client = await db.client.create({
      data: {
        orgId: org.id,
        name: `Test Client ${i}`,
        email: `test-client-${i}.${suffix}@example.com`,
        phone: `+44 20 7946 ${String(i).padStart(4, "0")}`,
        address: `${i} High Street, Testville`,
        notes: `Fake client ${i} created by dev-seed-clients`,
      },
    });
    created.push(client.id);
  }

  console.log(
    `dev-seed-clients: created ${created.length} clients in org "${org.name}" (${org.slug})`,
  );
}

main().catch((error) => {
  console.error(`dev-seed-clients: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
});
