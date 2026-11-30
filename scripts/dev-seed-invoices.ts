// scripts/dev-seed-invoices.ts
// Dev-only helper: creates fake draft invoices with line items in an
// organization so you can test invoices list, view, edit and delete locally.
//
// Usage:
//   npm run dev:seed-invoices -- <orgSlug> <count>
//
// Safety:
//   - Refuses to run when NODE_ENV === "production".
//   - Refuses to run against a DATABASE_URL host we cannot verify as dev
//     (only localhost/127.0.0.1 and *.neon.tech are allowed).
//   - Prints only what it did; never prints secrets or connection strings.

import { db } from "@/lib/db";
import { startOfTodayUTC, addDays } from "@/lib/money";

const LOCAL_HOSTS = ["localhost", "127.0.0.1", "0.0.0.0"];
const ALLOWED_HOST_SUFFIXES = [".neon.tech"];

function fail(message: string): never {
  console.error(`dev-seed-invoices: ${message}`);
  process.exit(1);
}

async function main(): Promise<void> {
  if (process.env.NODE_ENV === "production") {
    fail("refusing to run in production (NODE_ENV=production)");
  }

  const [orgSlug, countArg] = process.argv.slice(2);
  if (!orgSlug || !countArg) {
    fail('Usage: npx tsx scripts/dev-seed-invoices.ts <orgSlug> <count>');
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

  const client = await db.client.findFirst({
    where: { orgId: org.id },
    select: { id: true },
  });
  if (!client) {
    fail(`no client found in org "${org.slug}" — run dev:seed-clients first`);
  }

  const descriptions = ["Consulting", "Software license", "Hosting", "Design", "Training"];
  const today = startOfTodayUTC();
  const created: string[] = [];
  let number = 1;
  const existingMax = await db.invoice.findFirst({
    where: { orgId: org.id },
    select: { number: true },
    orderBy: { number: "desc" },
  });
  if (existingMax) number = existingMax.number + 1;

  for (let i = 1; i <= count; i++) {
    const itemCount = 1 + (i % 3);
    const items = [];
    for (let j = 0; j < itemCount; j++) {
      items.push({
        description: descriptions[j % descriptions.length],
        quantity: 1 + (j % 5),
        unitAmount: 1000 + j * 250,
        position: j,
      });
    }

    const invoice = await db.invoice.create({
      data: {
        orgId: org.id,
        clientId: client.id,
        number: number + i - 1,
        status: "DRAFT",
        currency: "GBP",
        vatBps: 2000,
        issueDate: addDays(today, -(i % 30)),
        dueDate: addDays(today, 14 + (i % 30)),
        notes: `Fake invoice ${number + i - 1} created by dev-seed-invoices`,
        items: { create: items },
      },
    });
    created.push(invoice.id);
  }

  console.log(
    `dev-seed-invoices: created ${created.length} invoices in org "${org.name}" (${org.slug}), numbers ${number}..${number + created.length - 1}`,
  );
}

main().catch((error) => {
  console.error(`dev-seed-invoices: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
});
