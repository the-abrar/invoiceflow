// src/lib/public-invoice.ts
// Pure helpers for the public (no-login) invoice page.
// Validates the publicId capability token, decides whether an invoice can be
// paid online, and builds the sanitized view sent to the public page.
// No DB, no Next.js, no secrets.

import { formatMoney, type Currency } from "@/lib/money";

export const PUBLIC_ID_HEX_LEN = 64;
export const PUBLIC_ID_REGEX = /^[0-9a-f]{64}$/;

// Minimum charge in minor units (100 minor units = £/$/€ 1.00).
// Stripe Checkout requires at least ~50 minor units depending on currency;
// 100 keeps us safely above every currency's minimum.
export const PUBLIC_MIN_CHARGE = 100;

export interface PublicInvoiceLine {
  description: string;
  quantity: number;
  unitAmount: string; // formatted money
  lineTotal: string; // formatted money
}

export interface PublicInvoiceView {
  publicId: string;
  invoiceNumber: string;
  status: string;
  currency: Currency;
  issueDate: string;
  dueDate: string;
  total: string;
  vat: string;
  subtotal: string;
  lines: PublicInvoiceLine[];
  paidAt: string | null;
  paymentNote: string | null;
  clientName: string;
  sellerName: string;
  canPay: boolean;
}

function sanitize(value: unknown): string {
  if (value == null) return "";
  return String(value)
    .replace(/[\u0000-\u001f\u007f-\u009f]/g, "")
    .replace(/[\u200b-\u200d\u2060\ufeff]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function isValidPublicId(id: unknown): id is string {
  return typeof id === "string" && PUBLIC_ID_REGEX.test(id);
}

export function canPayOnline(
  invoice: { status: string; total: number; stripeSessionId?: string | null },
): boolean {
  return invoice.status === "SENT" && invoice.total >= PUBLIC_MIN_CHARGE;
}

interface BuildPublicInvoiceViewInput {
  publicId: string;
  invoice: {
    number: number;
    status: string;
    currency: string;
    vatBps: number;
    issueDate: Date;
    dueDate: Date;
    paidAt: Date | null;
    paymentNote: string | null;
    total: number;
    vat: number;
    subtotal: number;
    client: { name: string };
    org: { name: string };
    items: Array<{
      description: string;
      quantity: number;
      unitAmount: number;
      position: number;
    }>;
  };
}

export function toPublicInvoiceView(input: BuildPublicInvoiceViewInput): PublicInvoiceView {
  const { publicId, invoice } = input;
  const { client, org } = invoice;
  const currency = invoice.currency as Currency;
  const lines: PublicInvoiceLine[] = [...invoice.items]
    .sort((a, b) => a.position - b.position)
    .map((item) => ({
      description: sanitize(item.description),
      quantity: item.quantity,
      unitAmount: formatMoney(item.unitAmount, currency),
      lineTotal: formatMoney(item.quantity * item.unitAmount, currency),
    }));

  const paidAt = invoice.paidAt ? invoice.paidAt.toISOString() : null;

  return {
    publicId,
    invoiceNumber: `INV-${String(invoice.number).padStart(4, "0")}`,
    status: invoice.status,
    currency,
    issueDate: invoice.issueDate.toISOString().slice(0, 10),
    dueDate: invoice.dueDate.toISOString().slice(0, 10),
    total: formatMoney(invoice.total, currency),
    vat: formatMoney(invoice.vat, currency),
    subtotal: formatMoney(invoice.subtotal, currency),
    lines,
    paidAt,
    paymentNote: invoice.paymentNote ? sanitize(invoice.paymentNote) : null,
    clientName: sanitize(client.name),
    sellerName: sanitize(org.name),
    canPay: canPayOnline({
      status: invoice.status,
      total: invoice.total,
      stripeSessionId: undefined,
    }),
  };
}
