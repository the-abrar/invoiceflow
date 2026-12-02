import { NextRequest, NextResponse } from "next/server";
import type Stripe from "stripe";
import { getStripe } from "@/lib/stripe";
import { processStripeEvent } from "@/lib/stripe-webhook";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Stripe may burst; signature verification is the gate. No rate limiting here.
const MAX_BODY_BYTES = 1024 * 1024; // ~1 MB

type StripeEventRow = {
  id: string;
  type: string;
  created: number;
  livemode: boolean;
  data: { object: unknown };
  customer?: string | null;
};

function log(message: string): void {
  console.log(`[stripe-webhook] ${message}`);
}

export async function GET() {
  return NextResponse.json({ error: "METHOD_NOT_ALLOWED" }, { status: 405 });
}

export async function POST(req: NextRequest): Promise<NextResponse> {
  const signature = req.headers.get("stripe-signature");
  if (!signature) {
    return NextResponse.json({ error: "INVALID_SIGNATURE" }, { status: 400 });
  }

  const contentLength = req.headers.get("content-length");
  if (contentLength && Number(contentLength) > MAX_BODY_BYTES) {
    return NextResponse.json({ error: "PAYLOAD_TOO_LARGE" }, { status: 413 });
  }

  const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!webhookSecret) {
    log("webhook not configured: STRIPE_WEBHOOK_SECRET is missing");
    return NextResponse.json({ error: "WEBHOOK_NOT_CONFIGURED" }, { status: 500 });
  }

  let raw: string;
  try {
    raw = await req.text();
  } catch {
    return NextResponse.json({ error: "INVALID_SIGNATURE" }, { status: 400 });
  }

  // Check the actual read length (covers missing/misleading content-length).
  if (Buffer.byteLength(raw, "utf8") > MAX_BODY_BYTES) {
    return NextResponse.json({ error: "PAYLOAD_TOO_LARGE" }, { status: 413 });
  }

  let event: Stripe.Event;
  try {
    // Verify the signature on the RAW body. Never call req.json() first.
    event = getStripe().webhooks.constructEvent(raw, signature, webhookSecret);
  } catch {
    return NextResponse.json({ error: "INVALID_SIGNATURE" }, { status: 400 });
  }

  // Live mode is forbidden: ignore with 200, nothing applied.
  if (event.livemode === true) {
    log(`ignored livemode event ${event.id} ${event.type}`);
    return NextResponse.json({ received: true }, { status: 200 });
  }

  const row: StripeEventRow = {
    id: event.id,
    type: event.type,
    created: event.created,
    livemode: event.livemode,
    data: { object: event.data.object },
    customer: (event.data.object as { customer?: string | null } | null)?.customer ?? null,
  };

  try {
    await processStripeEvent(row);
    return NextResponse.json({ received: true }, { status: 200 });
  } catch (error) {
    // Log only event id, type and error name: no payloads, no secrets.
    const errorName = error instanceof Error ? error.name : "Error";
    log(`processing failed ${row.id} ${row.type} ${errorName}`);
    return NextResponse.json({ error: "PROCESSING_FAILED" }, { status: 500 });
  }
}
