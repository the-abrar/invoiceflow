// src/app/dashboard/[orgSlug]/invoices/[invoiceId]/pdf/route.tsx
// Guarded, org-scoped invoice PDF route handler.
// Generates a PDF server-side with @react-pdf/renderer and returns it as a
// downloadable (or inline) response. No DB writes, no InvoiceEvent, no Stripe.

import { renderToBuffer } from "@react-pdf/renderer";
import { createElement } from "react";
import { getSessionUser } from "@/lib/session";
import { resolveOrgAccess } from "@/lib/tenant";
import { db } from "@/lib/db";
import { getInvoiceForOrg } from "@/app/dashboard/[orgSlug]/invoices/loader";
import { buildInvoicePdfModel } from "@/lib/invoice-pdf-model";
import { InvoiceDocument } from "@/lib/pdf/InvoiceDocument";
import { pdfRateLimit } from "@/lib/rate-limiter";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

export type PdfRouteContext = { params: Promise<{ orgSlug: string; invoiceId: string }> };

function jsonError(status: number, error: string): Response {
  return new Response(JSON.stringify({ error }), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

export async function GET(req: Request, { params }: PdfRouteContext): Promise<Response> {
  const { orgSlug, invoiceId } = await params;

  // Rate limit by user id (unknown for unauthenticated, handled before limit).
  const rateKey = `pdf:${orgSlug}`;

  const sessionState = await getSessionUser();
  if (sessionState.kind !== "authenticated") {
    return jsonError(401, "UNAUTHENTICATED");
  }

  const rateResult = pdfRateLimit(rateKey);
  if (!rateResult.allowed) {
    const retryAfter = Math.ceil((rateResult.resetAt - Date.now()) / 1000);
    return new Response(JSON.stringify({ error: "TOO_MANY_REQUESTS" }), {
      status: 429,
      headers: {
        "Content-Type": "application/json",
        "Retry-After": String(Math.max(1, retryAfter)),
      },
    });
  }

  const access = await resolveOrgAccess(sessionState.user.id, orgSlug, "MEMBER");
  if (!access.ok) {
    if (access.reason === "not_member") {
      // Same body as a missing invoice: never reveal the org exists.
      return jsonError(404, "NOT_FOUND");
    }
    return jsonError(403, "FORBIDDEN");
  }

  const ctx = access;

  const invoice = await getInvoiceForOrg(ctx, invoiceId);
  if (!invoice) {
    return jsonError(404, "NOT_FOUND");
  }

  const billing = await db.organization.findUnique({
    where: { id: ctx.org.id },
    select: { legalName: true, address: true, vatNumber: true, contactEmail: true, phone: true, name: true },
  });

  const model = buildInvoicePdfModel({
    org: {
      name: billing?.name ?? ctx.org.name,
      legalName: billing?.legalName ?? null,
      address: billing?.address ?? null,
      vatNumber: billing?.vatNumber ?? null,
      contactEmail: billing?.contactEmail ?? null,
      phone: billing?.phone ?? null,
    },
    client: {
      name: invoice.client?.name ?? "Unknown client",
      email: invoice.client?.email ?? null,
      vatNumber: invoice.client?.vatNumber ?? null,
      address: invoice.client?.address ?? null,
    },
    invoice: {
      number: invoice.number,
      status: invoice.status,
      currency: invoice.currency as "GBP" | "USD" | "EUR",
      vatBps: invoice.vatBps,
      issueDate: invoice.issueDate,
      dueDate: invoice.dueDate,
      paidAt: invoice.paidAt,
      paymentNote: invoice.paymentNote,
      notes: invoice.notes,
      items: (invoice.items ?? []).map((i) => ({
        description: i.description,
        quantity: i.quantity,
        unitAmount: i.unitAmount,
        position: i.position,
      })),
    },
  });

  let buffer: Buffer;
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    buffer = await renderToBuffer(createElement(InvoiceDocument, { model }) as any);
  } catch (error) {
    console.error("invoice-pdf: render failed:", error instanceof Error ? error.message : String(error));
    return jsonError(500, "PDF_FAILED");
  }

  const inline = new URL(req.url).searchParams.get("inline") === "1";
  const disposition = inline ? `inline; filename="${model.filename}"` : `attachment; filename="${model.filename}"`;

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return new Response(buffer as unknown as any, {
    status: 200,
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": disposition,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      "Content-Length": String(buffer.length),
    },
  });
}
