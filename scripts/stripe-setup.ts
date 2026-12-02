// scripts/stripe-setup.ts
// Dev-only helper: creates (or finds) the Stripe Product and recurring monthly
// Price for the InvoiceFlow Pro plan, and writes the price id into .env as
// STRIPE_PRO_PRICE_ID.
//
// Usage:
//   npm run stripe:setup
//
// Safety:
//   - Refuses to run when NODE_ENV === "production".
//   - Refuses to run against a DATABASE_URL host we cannot verify as dev
//     (only localhost/127.0.0.1 and *.neon.tech are allowed).
//   - Refuses non-test Stripe keys.
//   - Prints only pass/fail status; never prints the price id or secret key.
//
// Idempotent: re-running reuses the existing product/price matched by the
// lookup_key `invoiceflow_pro_monthly`.
//
// Also verifies a Stripe Customer Portal configuration exists in test mode.
// If the portal cannot be configured via the API, prints the dashboard click
// path instead of failing silently.

import { writeFileSync, readFileSync } from "fs";
import path from "path";
import { getStripe, getProPriceId } from "@/lib/stripe";

const LOCAL_HOSTS = ["localhost", "127.0.0.1", "0.0.0.0"];
const ALLOWED_HOST_SUFFIXES = [".neon.tech"];

const PRODUCT_NAME = "InvoiceFlow Pro";
const LOOKUP_KEY = "invoiceflow_pro_monthly";
const UNIT_AMOUNT = 900; // GBP 9.00 in minor units
const CURRENCY = "gbp";

function fail(message: string): never {
  console.error(`stripe-setup: ${message}`);
  process.exit(1);
}

function envPath(): string {
  return path.resolve(process.cwd(), ".env");
}

function readEnvLines(): string[] {
  const path = envPath();
  try {
    return readFileSync(path, "utf8").split(/\r?\n/);
  } catch {
    return [];
  }
}

function writePriceIdToEnv(priceId: string): void {
  const path = envPath();
  const lines = readEnvLines();
  const key = "STRIPE_PRO_PRICE_ID";
  const existingIndex = lines.findIndex((line) => line.startsWith(`${key}=`));
  const line = `${key}=${priceId}`;
  if (existingIndex >= 0) {
    lines[existingIndex] = line;
  } else {
    lines.push(line);
  }
  writeFileSync(path, lines.join("\n"), "utf8");
}

async function main(): Promise<void> {
  if (process.env.NODE_ENV === "production") {
    fail("refusing to run in production (NODE_ENV=production)");
  }

  // getStripe throws if the key is missing or not a test key.
  const stripe = getStripe();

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

  // --- Product: find or create ---
  let productId: string;
  const existingProducts = await stripe.products.list({
    active: true,
    limit: 100,
  });
  const existing = existingProducts.data.find((p) => p.name === PRODUCT_NAME);
  if (existing) {
    productId = existing.id;
  } else {
    const product = await stripe.products.create({
      name: PRODUCT_NAME,
      active: true,
    });
    productId = product.id;
  }

  // --- Price: find or create by lookup_key (idempotent) ---
  let priceId: string;
  const existingPrices = await stripe.prices.list({
    lookup_keys: [LOOKUP_KEY],
    limit: 1,
  });
  if (existingPrices.data.length > 0) {
    priceId = existingPrices.data[0].id;
  } else {
    const price = await stripe.prices.create({
      lookup_key: LOOKUP_KEY,
      unit_amount: UNIT_AMOUNT,
      currency: CURRENCY,
      recurring: { interval: "month" },
      product: productId,
    });
    priceId = price.id;
  }

  writePriceIdToEnv(priceId);

  // --- Customer Portal configuration: verify or create ---
  try {
    const configs = await stripe.billingPortal.configurations.list({ limit: 1 });
    if (configs.data.length === 0) {
      await stripe.billingPortal.configurations.create({
        features: {
          customer_update: { enabled: true, allowed_updates: ["address", "shipping", "tax_id"] },
          subscription_update: { enabled: true, default_allowed_updates: ["price"], proration_behavior: "create_prorations" },
          subscription_cancel: { enabled: true, mode: "at_period_end" },
        },
      });
    }
  } catch {
    // Portal configuration may require dashboard setup. Do not fail silently.
    console.error(
      "stripe-setup: could not verify/create the Customer Portal configuration via the API. " +
        "In the Stripe Dashboard (Test mode), go to Settings > Billing > Customer portal, " +
        "enable 'Subscription update/cancel' and 'Customer update', then Save.",
    );
  }

  console.log("price configured: yes");

  // Verify the price id can be read back (without printing it).
  void getProPriceId();
}

main().catch((error) => {
  console.error(`stripe-setup: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
});
