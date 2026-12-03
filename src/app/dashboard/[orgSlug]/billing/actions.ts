"use server";

// src/app/dashboard/[orgSlug]/billing/actions.ts
// Billing server actions (Pro plan, Stripe test mode). Every action guards
// with requireOrgAction(slug, "billing:manage"); the org id always comes from
// the guard, never from form data or Stripe return URLs. The Stripe price is
// read from server env (STRIPE_PRO_PRICE_ID), never from the client.
//
// IMPORTANT: NO action in this file sets Organization.plan. Plan changes
// happen only via Stripe webhooks on Day 11 (signature verified). This file is
// test-mode only: live keys are refused by src/lib/stripe.ts.

import { redirect } from "next/navigation";
import { requireOrgAction } from "@/lib/tenant";
import { db } from "@/lib/db";
import { getStripe, getProPriceId } from "@/lib/stripe";
import { checkoutRateLimit } from "@/lib/rate-limiter";
import { isDemoOrg } from "@/lib/demo-safety";

type BillingError =
  | "UNAUTHENTICATED"
  | "NOT_FOUND"
  | "FORBIDDEN"
  | "ALREADY_PRO"
  | "STRIPE_NOT_CONFIGURED"
  | "STRIPE_ERROR"
  | "DEMO_DISABLED";

export type BillingActionResult =
  | { ok: true }
  | { ok: false; error: BillingError; message?: string };

const ERROR_MESSAGE: Record<BillingError, string> = {
  UNAUTHENTICATED: "Please sign in to manage billing.",
  NOT_FOUND: "Organization not found.",
  FORBIDDEN: "You don't have permission to manage billing in this organization.",
  ALREADY_PRO: "This organization is already on the Pro plan.",
  STRIPE_NOT_CONFIGURED: "Stripe is not configured yet. Ask an administrator to set up billing.",
  STRIPE_ERROR: "Could not reach Stripe. Please try again later.",
  DEMO_DISABLED: "Billing is disabled in the demo.",
};

function baseUrl(): string {
  return process.env.AUTH_URL ?? "http://localhost:3000";
}

function stripeNotConfigured(): BillingActionResult {
  return { ok: false, error: "STRIPE_NOT_CONFIGURED", message: ERROR_MESSAGE.STRIPE_NOT_CONFIGURED };
}

function stripeError(): BillingActionResult {
  // Never echo a stack trace or key to the client.
  return { ok: false, error: "STRIPE_ERROR", message: ERROR_MESSAGE.STRIPE_ERROR };
}

/**
 * Starts a Stripe Checkout Subscription session for the Pro plan.
 * OWNER only. Redirects to Stripe Checkout on success.
 * No plan is set here; the plan changes via webhook on Day 11.
 */
export async function startCheckoutAction(orgSlug: string): Promise<BillingActionResult> {
  const guard = await requireOrgAction(orgSlug, "billing:manage");
  if (!guard.ok) {
    return { ok: false, error: guard.error, message: ERROR_MESSAGE[guard.error] };
  }
  if (isDemoOrg(guard.ctx.org)) {
    return { ok: false, error: "DEMO_DISABLED", message: ERROR_MESSAGE.DEMO_DISABLED };
  }

  const orgId = guard.ctx.org.id;
  const userId = guard.ctx.userId;

  // Rate limit: 5 checkout starts per user per minute.
  if (!checkoutRateLimit(userId).allowed) {
    return { ok: false, error: "STRIPE_ERROR", message: "Too many checkout attempts. Please wait a minute and try again." };
  }

  let stripe;
  try {
    stripe = getStripe();
  } catch {
    return stripeNotConfigured();
  }

  // Load the org's current plan from the database (source of truth).
  let org: { id: string; plan: string; stripeCustomerId: string | null; contactEmail: string | null; name: string } | null;
  try {
    org = await db.organization.findUnique({
      where: { id: orgId },
      select: { id: true, plan: true, stripeCustomerId: true, contactEmail: true, name: true },
    });
  } catch {
    return stripeError();
  }
  if (!org) {
    return { ok: false, error: "NOT_FOUND", message: ERROR_MESSAGE.NOT_FOUND };
  }
  if (org.plan === "PRO") {
    return { ok: false, error: "ALREADY_PRO", message: ERROR_MESSAGE.ALREADY_PRO };
  }

  let priceId: string;
  try {
    priceId = getProPriceId();
  } catch {
    return stripeNotConfigured();
  }

  // Resolve the owner's email for the Stripe customer record.
  let customerEmail: string | undefined = org.contactEmail ?? undefined;
  try {
    const user = await db.user.findUnique({ where: { id: userId }, select: { email: true } });
    if (user?.email) customerEmail = user.email;
  } catch {
    // fall back to org.contactEmail
  }

  // Ensure a Stripe Customer exists (race-safe via idempotency key + conditional update).
  let customerId = org.stripeCustomerId;
  if (!customerId) {
    const idempotencyKey = `if_customer_${orgId}`;
    let createdCustomerId: string | null = null;
    try {
      const created = await stripe.customers.create(
        { email: customerEmail, name: org.name, metadata: { orgId } },
        { idempotencyKey },
      );
      createdCustomerId = created.id;
    } catch {
      // Another concurrent request may own the idempotency key; fall through to re-read.
    }

    if (createdCustomerId) {
      const updated = await db.organization.updateMany({
        where: { id: orgId, stripeCustomerId: null },
        data: { stripeCustomerId: createdCustomerId },
      });
      if (updated.count === 1) {
        customerId = createdCustomerId;
      } else {
        const fresh = await db.organization.findUnique({
          where: { id: orgId },
          select: { stripeCustomerId: true },
        });
        customerId = fresh?.stripeCustomerId ?? null;
      }
    }
  }

  if (!customerId) {
    return stripeError();
  }

  let session;
  try {
    session = await stripe.checkout.sessions.create({
      mode: "subscription",
      line_items: [{ price: priceId, quantity: 1 }],
      customer: customerId,
      client_reference_id: orgId,
      metadata: { orgId },
      subscription_data: { metadata: { orgId } },
      success_url: `${baseUrl()}/dashboard/${orgSlug}/billing?checkout=success`,
      cancel_url: `${baseUrl()}/dashboard/${orgSlug}/billing?checkout=cancelled`,
      allow_promotion_codes: false,
    });
  } catch {
    return stripeError();
  }

  // redirect is outside any try/catch so NEXT_REDIRECT is never swallowed.
  redirect(session.url!);
}

/**
 * Opens the Stripe Customer Portal for this org's customer.
 * OWNER only. Redirects to the portal on success.
 */
export async function openPortalAction(orgSlug: string): Promise<BillingActionResult> {
  const guard = await requireOrgAction(orgSlug, "billing:manage");
  if (!guard.ok) {
    return { ok: false, error: guard.error, message: ERROR_MESSAGE[guard.error] };
  }
  if (isDemoOrg(guard.ctx.org)) {
    return { ok: false, error: "DEMO_DISABLED", message: ERROR_MESSAGE.DEMO_DISABLED };
  }

  const orgId = guard.ctx.org.id;

  let stripe;
  try {
    stripe = getStripe();
  } catch {
    return stripeNotConfigured();
  }

  let org: { stripeCustomerId: string | null } | null;
  try {
    org = await db.organization.findUnique({
      where: { id: orgId },
      select: { stripeCustomerId: true },
    });
  } catch {
    return stripeError();
  }
  if (!org) {
    return { ok: false, error: "NOT_FOUND", message: ERROR_MESSAGE.NOT_FOUND };
  }
  if (!org.stripeCustomerId) {
    return {
      ok: false,
      error: "STRIPE_ERROR",
      message: "No billing account yet. Upgrade to Pro first.",
    };
  }

  let session;
  try {
    session = await stripe.billingPortal.sessions.create({
      customer: org.stripeCustomerId,
      return_url: `${baseUrl()}/dashboard/${orgSlug}/billing`,
    });
  } catch {
    return stripeError();
  }

  redirect(session.url!);
}
