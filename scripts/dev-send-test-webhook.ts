// scripts/dev-send-test-webhook.ts
// Dev-only helper: builds a SIGNED fake Stripe event and POSTs it to the local
// webhook route. Used to test Day 11 webhook handling without Stripe CLI.
//
// Usage:
//   npm run dev:send-webhook -- <fixture> [orgSlug]
// Fixtures:
//   subscription-active   customer.subscription.updated, status=active  (org -> PRO)
//   subscription-canceled customer.subscription.updated, status=canceled (org -> FREE)
//   payment-success       checkout.session.completed, mode=payment, paid (marks invoice PAID)
//   bad-signature         valid-shaped event signed with a wrong secret -> 400
//   duplicate             same event id as subscription-active -> 200 duplicate
//
// Safety:
//   - Refuses to run when NODE_ENV === "production".
//   - Refuses to run against a DATABASE_URL host we cannot verify as dev.
//   - Never prints the webhook secret or any Stripe keys.
//   - Requires STRIPE_WEBHOOK_SECRET (to sign) and STRIPE_SECRET_KEY (test key,
//     needed to build the Stripe client for generateTestHeaderString).

import { getStripe } from "@/lib/stripe";

const LOCAL_HOSTS = ["localhost", "127.0.0.1", "0.0.0.0"];
const ALLOWED_HOST_SUFFIXES = [".neon.tech"];
const BASE_URL = "http://localhost:3000";
const WEBHOOK_PATH = "/api/webhooks/stripe";

function fail(message: string): never {
  console.error(`dev-send-test-webhook: ${message}`);
  process.exit(1);
}

function nowSeconds(): number {
  return Math.floor(Date.now() / 1000);
}

function futureSeconds(): number {
  return Math.floor(Date.now() / 1000) + 30 * 24 * 60 * 60; // ~30 days
}

async function main(): Promise<void> {
  if (process.env.NODE_ENV === "production") {
    fail("refusing to run in production (NODE_ENV=production)");
  }

  const [fixture, orgSlug] = process.argv.slice(2);
  if (!fixture) {
    fail('Usage: npx tsx scripts/dev-send-test-webhook.ts <fixture> [orgSlug] [invoiceId]');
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

  const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!webhookSecret || !webhookSecret.startsWith("whsec_")) {
    fail("STRIPE_WEBHOOK_SECRET is missing or invalid in .env (must start with whsec_)");
  }

  const stripe = getStripe(); // throws if STRIPE_SECRET_KEY is missing / not a test key

  const orgId = orgSlug ? `dev_org_${orgSlug}` : undefined;

  let event: unknown;
  switch (fixture) {
    case "subscription-active": {
      if (!orgId) fail("subscription-active requires an orgSlug");
      event = {
        id: "evt_test_subscription_active",
        type: "customer.subscription.updated",
        created: nowSeconds(),
        livemode: false,
        data: {
          object: {
            id: "sub_test_active",
            status: "active",
            metadata: { orgId },
            customer: `cus_test_${orgId}`,
            cancel_at_period_end: false,
            client_reference_id: orgId,
            items: { data: [{ current_period_end: futureSeconds() }] },
          },
        },
      };
      break;
    }
    case "subscription-canceled": {
      if (!orgId) fail("subscription-canceled requires an orgSlug");
      event = {
        id: "evt_test_subscription_canceled",
        type: "customer.subscription.updated",
        created: nowSeconds(),
        livemode: false,
        data: {
          object: {
            id: "sub_test_canceled",
            status: "canceled",
            metadata: { orgId },
            customer: `cus_test_${orgId}`,
            cancel_at_period_end: false,
            client_reference_id: orgId,
            items: { data: [{ current_period_end: futureSeconds() }] },
          },
        },
      };
      break;
    }
    case "bad-signature": {
      event = {
        id: "evt_test_bad_signature",
        type: "customer.subscription.updated",
        created: nowSeconds(),
        livemode: false,
        data: { object: { id: "sub_test_bad", status: "canceled" } },
      };
      break;
    }
    case "duplicate": {
      if (!orgId) fail("duplicate requires an orgSlug");
      event = {
        id: "evt_test_subscription_active", // same id as subscription-active
        type: "customer.subscription.updated",
        created: nowSeconds(),
        livemode: false,
        data: {
          object: {
            id: "sub_test_active",
            status: "active",
            metadata: { orgId },
            customer: `cus_test_${orgId}`,
            cancel_at_period_end: false,
            client_reference_id: orgId,
            items: { data: [{ current_period_end: futureSeconds() }] },
          },
        },
      };
      break;
    }
    case "payment-success": {
      if (!orgId) fail("payment-success requires an orgSlug");
      const invoiceId = process.argv[4];
      if (!invoiceId) fail("payment-success requires an invoiceId as the 4th argument");
      event = {
        id: `evt_test_payment_${invoiceId}`,
        type: "checkout.session.completed",
        created: nowSeconds(),
        livemode: false,
        data: {
          object: {
            id: `cs_test_payment_${invoiceId}`,
            mode: "payment",
            payment_status: "paid",
            metadata: { orgId, invoiceId },
            customer: `cus_test_${orgId}`,
            client_reference_id: invoiceId,
            payment_intent: `pi_test_${invoiceId}`,
            amount_total: 16000,
          },
        },
      };
      break;
    }
    default:
      fail(`unknown fixture "${fixture}"; use: subscription-active, subscription-canceled, payment-success, bad-signature, duplicate`);
  }

  const payload = JSON.stringify(event);

  // Sign with the real secret except for bad-signature (wrong secret -> 400).
  const secret = fixture === "bad-signature" ? "whsec_wrong_do_not_use" : webhookSecret;
  const signature = stripe.webhooks.generateTestHeaderString({ payload, secret });

  let response: Response;
  try {
    response = await fetch(`${BASE_URL}${WEBHOOK_PATH}`, {
      method: "POST",
      headers: {
        "stripe-signature": signature,
        "content-type": "application/json",
        "content-length": String(Buffer.byteLength(payload, "utf8")),
      },
      body: payload,
    });
  } catch (error) {
    fail(`request failed: ${error instanceof Error ? error.message : String(error)}`);
  }

  const body = await response.text();
  // Print only status and a short body: never the secret.
  console.log(
    `dev-send-test-webhook: fixture="${fixture}" status=${response.status} body=${body.slice(0, 200)}`,
  );
}

main().catch((error) => {
  console.error(
    `dev-send-test-webhook: ${error instanceof Error ? error.message : String(error)}`,
  );
  process.exit(1);
});
