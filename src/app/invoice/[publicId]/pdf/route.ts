// src/app/invoice/[publicId]/pdf/route.ts
// Public (no-login) PDF download for an invoice identified by its publicId
// capability token. No auth guard: the publicId IS the authorization.
// Generates the PDF server-side with @react-pdf/renderer and returns it as a
// downloadable response.

import { renderToBuffer } from "@react-pdf/renderer";
import { createElement } from "react";
import { db } from "@/lib/db";
import { buildInvoicePdfModel } from "@/lib/invoice-pdf-model";
import { InvoiceDocument } from "@/lib/pdf/InvoiceDocument";
import { isValidPublicId } from "@/lib/public-invoice";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

export type PdfRouteContext = { params: Promise<{ publicId: string }> };

function jsonError(status: number, error: string): Response {
  return new Response(JSON.stringify({ error }), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

export async function GET(
  _req: Request,
  { params }: PdfRouteContext
): Promise<Response> {
  const { publicId } = await params;
  if (!isValidPublicId(publicId)) {
    return jsonError(400, "INVALID_LINK");
  }

  const invoice = await db.invoice.findUnique({
    where: { publicId },
    select: {
      id: true,
      number: true,
      status: true,
      currency: true,
      vatBps: true,
      issueDate: true,
      dueDate: true,
      paidAt: true,
      paymentNote: true,
      notes: true,
      items: {
        select: { description: true, quantity: true, unitAmount: true, position: true },
        orderBy: { position: "asc" },
      },
      client: {
        select: { name: true, email: true, vatNumber: true, address: true },
      },
      org: {
        select: {
          name: true,
          legalName: true,
          address: true,
          vatNumber: true,
          contactEmail: true,
          phone: true,
        },
      },
    },
  });

  if (!invoice) {
    return jsonError(404, "NOT_FOUND");
  }

  const model = buildInvoicePdfModel({
    org: {
      name: invoice.org.name,
      legalName: invoice.org.legalName ?? null,
      address: invoice.org.address ?? null,
      vatNumber: invoice.org.vatNumber ?? null,
      contactEmail: invoice.org.contactEmail ?? null,
      phone: invoice.org.phone ?? null,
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
    console.error("public-pdf: render failed:", error instanceof Error ? error.message : String(error));
    return jsonError(500, "PDF_FAILED");
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return new Response(buffer as unknown as any, {
    status: 200,
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${model.filename}"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      "Content-Length": String(buffer.length),
    },
  });
}
