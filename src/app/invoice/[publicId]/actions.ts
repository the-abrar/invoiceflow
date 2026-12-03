"use server";

// src/app/invoice/[publicId]/actions.ts
// Public (no-login) server action: starts a Stripe Checkout (mode: payment)
// session for an invoice identified by its publicId capability token.
// No auth guard: the publicId IS the authorization. The org id comes from the
// invoice row, never from the caller.

import { db } from "@/lib/db";
import { getStripe } from "@/lib/stripe";
import { isValidPublicId, PUBLIC_MIN_CHARGE } from "@/lib/public-invoice";
import { calcTotals } from "@/lib/money";

export type PayInvoiceActionState = {
  ok?: boolean;
  error?: "NOT_FOUND" | "NOT_PAYABLE" | "STRIPE_ERROR" | "INVALID_LINK";
  message?: string;
  checkoutUrl?: string;
};

const ERROR_MESSAGE: Record<string, string> = {
  INVALID_LINK: "Invalid invoice link.",
  NOT_FOUND: "Invoice not found.",
  NOT_PAYABLE: "This invoice cannot be paid online.",
  STRIPE_ERROR: "Could not start payment. Please try again later.",
};

export async function payInvoiceAction(
  publicId: string
): Promise<PayInvoiceActionState> {
  if (!isValidPublicId(publicId)) {
    return { ok: false, error: "INVALID_LINK", message: ERROR_MESSAGE.INVALID_LINK };
  }

  // Raw db (not tenantDb): the public page is unauthenticated, so there is no
  // org guard. We still scope by publicId which is unique across all orgs.
  const inv = await db.invoice.findUnique({
    where: { publicId },
    select: {
      id: true,
      orgId: true,
      number: true,
      status: true,
      currency: true,
      vatBps: true,
      items: {
        select: { quantity: true, unitAmount: true },
      },
      stripeSessionId: true,
      org: { select: { isDemo: true } },
    },
  });

  if (!inv) {
    return { ok: false, error: "NOT_FOUND", message: ERROR_MESSAGE.NOT_FOUND };
  }

  // Demo invoices cannot be paid online (no Stripe call).
  if (inv.org.isDemo) {
    return { ok: false, error: "NOT_PAYABLE", message: "Billing is disabled in the demo." };
  }

  // Recompute total server-side; never trust a client-supplied amount.
  const totals = calcTotals(
    inv.items.map((i) => ({ quantity: i.quantity, unitAmount: i.unitAmount })),
    inv.vatBps,
  );

  if (inv.status !== "SENT" || totals.total < PUBLIC_MIN_CHARGE) {
    return { ok: false, error: "NOT_PAYABLE", message: ERROR_MESSAGE.NOT_PAYABLE };
  }

  // Idempotency: if a checkout session already exists for this invoice, reuse it.
  if (inv.stripeSessionId) {
    const existing = await getStripe().checkout.sessions.retrieve(inv.stripeSessionId).catch(() => null);
    if (existing) {
      return { ok: true, checkoutUrl: existing.url ?? undefined };
    }
  }

  const baseUrl = process.env.AUTH_URL ?? "";
  const successUrl = `${baseUrl.replace(/\/$/, "")}/invoice/${publicId}?payment=success`;
  const cancelUrl = `${baseUrl.replace(/\/$/, "")}/invoice/${publicId}?payment=canceled`;
  const expiresAt = Math.floor(Date.now() / 1000) + 24 * 60 * 60; // 24 hours

  let session;
  try {
    session = await getStripe().checkout.sessions.create({
      mode: "payment",
      line_items: [
        {
          price_data: {
            currency: inv.currency.toLowerCase(),
            product_data: {
              name: `Invoice INV-${String(inv.number).padStart(4, "0")}`,
            },
            unit_amount: totals.total,
          },
          quantity: 1,
        },
      ],
      metadata: {
        invoiceId: inv.id,
        orgId: inv.orgId,
      },
      client_reference_id: inv.id,
      success_url: successUrl,
      cancel_url: cancelUrl,
      expires_at: expiresAt,
    });
  } catch {
    return { ok: false, error: "STRIPE_ERROR", message: ERROR_MESSAGE.STRIPE_ERROR };
  }

  // Store the session id on the invoice (informational, overwritten on each attempt).
  try {
    await db.invoice.update({
      where: { id: inv.id },
      data: { stripeSessionId: session.id },
    });
  } catch {
    // Non-fatal: the session was created; we just can't record its id.
  }

  return { ok: true, checkoutUrl: session.url ?? undefined };
}
