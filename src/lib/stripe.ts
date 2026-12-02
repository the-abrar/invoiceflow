// src/lib/stripe.ts
// Stripe client for invoiceflow. STRIPE TEST MODE ONLY.
//
// This portfolio project runs in Stripe test mode only. A live key
// (sk_live_* / anything that is not sk_test_) is refused outright: nothing
// Stripe-related runs with it.
//
// The Stripe SDK's own default pinned API version is used (no hardcoded
// `apiVersion`), so the SDK stays current with its pinned API version.

import "server-only";

import Stripe from "stripe";

let stripeInstance: Stripe | null = null;

/**
 * Returns a lazily created Stripe client bound to STRIPE_SECRET_KEY.
 * Throws a clear error if the key is missing or not a test key.
 * Never logs the key or full Stripe objects.
 */
export function getStripe(): Stripe {
  const secretKey = process.env.STRIPE_SECRET_KEY;
  if (!secretKey || !secretKey.startsWith("sk_test_")) {
    throw new Error(
      "Stripe is not configured for test mode. Set STRIPE_SECRET_KEY to a Stripe " +
        "test key (sk_test_...) in .env. Live keys (sk_live_*) are forbidden: " +
        "this portfolio project runs in Stripe test mode only.",
    );
  }
  if (!stripeInstance) {
    // No apiVersion: the SDK's default pinned API version is used.
    stripeInstance = new Stripe(secretKey);
  }
  return stripeInstance;
}

/**
 * Returns the configured Pro price id (STRIPE_PRO_PRICE_ID).
 * Optional at build time; required only when a billing action runs.
 * Throws a friendly error if missing.
 */
export function getProPriceId(): string {
  const priceId = process.env.STRIPE_PRO_PRICE_ID;
  if (!priceId) {
    throw new Error(
      "STRIPE_PRO_PRICE_ID is not set. Run `npm run stripe:setup` in dev to " +
        "create the Pro price and write it to .env.",
    );
  }
  return priceId;
}
