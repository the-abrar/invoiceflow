// src/app/api/invoice/[publicId]/status/route.ts
// Public API: returns the current status of an invoice identified by its
// publicId capability token. No auth: the publicId IS the authorization.
// Used by PaymentStatusPoller to detect when a Stripe payment has completed.

import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { isValidPublicId } from "@/lib/public-invoice";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ publicId: string }> }
): Promise<NextResponse> {
  const { publicId } = await params;
  if (!isValidPublicId(publicId)) {
    return NextResponse.json({ error: "INVALID_LINK" }, { status: 400 });
  }

  const invoice = await db.invoice.findUnique({
    where: { publicId },
    select: { id: true, status: true, stripePaymentIntentId: true },
  });

  if (!invoice) {
    return NextResponse.json({ error: "NOT_FOUND" }, { status: 404 });
  }

  return NextResponse.json({
    status: invoice.status,
    paid: invoice.status === "PAID",
    stripePaymentIntentId: invoice.stripePaymentIntentId,
  });
}
