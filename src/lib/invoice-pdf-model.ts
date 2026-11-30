// src/lib/invoice-pdf-model.ts
// Pure PDF model builder. No React, no DB, no business logic beyond formatting.
//
// Inputs are the already-guarded org, client and invoice rows. All amounts are
// recomputed server-side with calcTotals from stored items; nothing from the
// client is trusted. All text is sanitized so control characters and zero-width
// characters can never reach the PDF.

import { calcTotals, formatBps, formatInvoiceNumber, formatMoney, type Currency, displayStatus } from "./money";

const CONTROL_CHARS = /[\u0000-\u001f\u007f-\u009f]/g;
const ZERO_WIDTH = /[\u200b-\u200d\u2060\ufeff]/g;
const MAX_FIELD = 500;
const MAX_DESCRIPTION = 500;
const MAX_ADDRESS_LINES = 5;

export interface PdfLineItem {
  position: number;
  description: string;
  quantity: string;
  unitPrice: string;
  lineTotal: string;
}

export interface PdfSellerBlock {
  name: string;
  addressLines: string[];
  vatNumber: string | null;
  contactEmail: string | null;
  phone: string | null;
}

export interface PdfClientBlock {
  name: string;
  email: string | null;
  addressLines: string[];
  vatNumber: string | null;
}

export interface InvoicePdfModel {
  seller: PdfSellerBlock;
  client: PdfClientBlock;
  invoiceNumber: string;
  issueDate: string;
  dueDate: string;
  status: string; // DRAFT | SENT | PAID | OVERDUE
  paidDate: string | null;
  paidNote: string | null;
  currency: Currency;
  lines: PdfLineItem[];
  subtotal: string;
  vatLabel: string; // e.g. "VAT (20%)"
  vat: string;
  total: string;
  notes: string | null;
  filename: string; // e.g. "INV-0012.pdf"
}

interface ModelOrg {
  name: string;
  legalName?: string | null;
  address?: string | null;
  vatNumber?: string | null;
  contactEmail?: string | null;
  phone?: string | null;
}

interface ModelClient {
  name: string;
  email?: string | null;
  phone?: string | null;
  vatNumber?: string | null;
  address?: string | null;
}

interface ModelInvoiceItem {
  description: string;
  quantity: number;
  unitAmount: number;
  position: number;
}

interface ModelInvoice {
  number: number;
  status: string;
  currency: string;
  vatBps: number;
  issueDate: Date;
  dueDate: Date;
  paidAt: Date | null;
  paymentNote: string | null;
  notes: string | null;
  items: ModelInvoiceItem[];
}

interface BuildInvoicePdfModelInput {
  org: ModelOrg;
  client: ModelClient;
  invoice: ModelInvoice;
  now?: Date;
}

function sanitize(value: unknown): string {
  if (value == null) return "";
  return String(value)
    .replace(CONTROL_CHARS, "")
    .replace(ZERO_WIDTH, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, MAX_FIELD);
}

function sanitizeDescription(value: unknown): string {
  return String(value == null ? "" : value)
    .replace(CONTROL_CHARS, "")
    .replace(ZERO_WIDTH, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, MAX_DESCRIPTION);
}

function addressLines(value: string | null | undefined): string[] {
  if (!value) return [];
  return String(value)
    .split(/\r?\n/)
    .map((line) => line.replace(CONTROL_CHARS, "").replace(ZERO_WIDTH, "").replace(/\s+/g, " ").trim().slice(0, MAX_FIELD))
    .filter((line) => line.length > 0)
    .slice(0, MAX_ADDRESS_LINES);
}

function formatDateUtc(date: Date): string {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "UTC",
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(date);
}

function buildFilename(invoiceNumber: number): string {
  return `INV-${String(invoiceNumber).padStart(4, "0")}.pdf`;
}

export function buildInvoicePdfModel(input: BuildInvoicePdfModelInput): InvoicePdfModel {
  const { org, client, invoice, now = new Date() } = input;

  const sellerName = sanitize(org.legalName ?? org.name);
  const clientName = sanitize(client.name);

  const totals = calcTotals(
    invoice.items.map((i) => ({ quantity: i.quantity, unitAmount: i.unitAmount })),
    invoice.vatBps,
  );

  const currency = invoice.currency as Currency;
  const status = displayStatus({ status: invoice.status, dueDate: invoice.dueDate }, now);

  const lineRows: PdfLineItem[] = [...invoice.items]
    .sort((a, b) => a.position - b.position)
    .map((item) => ({
      position: item.position,
      description: sanitizeDescription(item.description),
      quantity: String(item.quantity),
      unitPrice: formatMoney(item.unitAmount, currency),
      lineTotal: formatMoney(item.quantity * item.unitAmount, currency),
    }));

  const vatLabel = totals.vat === 0 ? "VAT (0%)" : `VAT (${formatBps(invoice.vatBps)})`;

  let paidDate: string | null = null;
  let paidNote: string | null = null;
  if (invoice.status === "PAID" && invoice.paidAt) {
    paidDate = formatDateUtc(invoice.paidAt);
    paidNote = invoice.paymentNote ? sanitize(invoice.paymentNote) : null;
  }

  const model: InvoicePdfModel = {
    seller: {
      name: sellerName,
      addressLines: addressLines(org.address),
      vatNumber: org.vatNumber ? sanitize(org.vatNumber) : null,
      contactEmail: org.contactEmail ? sanitize(org.contactEmail) : null,
      phone: org.phone ? sanitize(org.phone) : null,
    },
    client: {
      name: clientName,
      email: client.email ? sanitize(client.email) : null,
      addressLines: addressLines(client.address),
      vatNumber: client.vatNumber ? sanitize(client.vatNumber) : null,
    },
    invoiceNumber: formatInvoiceNumber(invoice.number),
    issueDate: formatDateUtc(invoice.issueDate),
    dueDate: formatDateUtc(invoice.dueDate),
    status,
    paidDate,
    paidNote,
    currency,
    lines: lineRows,
    subtotal: formatMoney(totals.subtotal, currency),
    vatLabel,
    vat: formatMoney(totals.vat, currency),
    total: formatMoney(totals.total, currency),
    notes: invoice.notes ? sanitize(invoice.notes) : null,
    filename: buildFilename(invoice.number),
  };

  return model;
}
