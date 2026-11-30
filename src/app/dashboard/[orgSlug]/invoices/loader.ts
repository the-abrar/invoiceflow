// src/app/dashboard/[orgSlug]/invoices/loader.ts
// Testable tenant-scoped loaders for invoices. The org id always comes from
// the guard result (ctx.org.id), never from the caller's arguments.

import { tenantDb } from "@/lib/tenant-db";
import type { OrgAccessSuccess } from "@/lib/tenant";
import { startOfTodayUTC } from "@/lib/money";

export interface InvoiceListItem {
  id: string;
  publicId: string;
  number: number;
  status: string;
  currency: string;
  vatBps: number;
  issueDate: Date;
  dueDate: Date;
  client: { id: string; name: string; email: string } | null;
  items: { id: string; invoiceId: string; quantity: number; unitAmount: number }[];
}

export interface InvoiceListFilters {
  q?: string;
  status?: "all" | "draft" | "sent" | "paid" | "overdue";
  page?: number;
  pageSize?: number;
  sort?: "number" | "issue" | "due";
  dir?: "asc" | "desc";
}

export interface InvoiceListResult {
  invoices: InvoiceListItem[];
  total: number;
  page: number;
  pageSize: number;
  pageCount: number;
}

const DEFAULT_PAGE_SIZE = 10;
const MAX_PAGE_SIZE = 100;
const MAX_SEARCH_LENGTH = 100;

export interface InvoiceView {
  id: string;
  publicId: string;
  number: number;
  status: string;
  currency: string;
  vatBps: number;
  issueDate: Date;
  dueDate: Date;
  paidAt: Date | null;
  sentAt: Date | null;
  lastEmailedAt: Date | null;
  emailCount: number;
  paymentNote: string | null;
  notes: string | null;
  clientId: string;
  client: { id: string; name: string; email: string; phone: string | null; address: string | null; vatNumber: string | null } | null;
  items: { id: string; description: string; quantity: number; unitAmount: number; position: number }[];
}

/**
 * Fetches a single invoice scoped to the caller's org, with its line items
 * ordered by position and its client.
 */
export async function getInvoiceForOrg(
  ctx: OrgAccessSuccess,
  invoiceId: string
): Promise<InvoiceView | null> {
  const orgId = ctx.org.id;
  const invoice = await tenantDb(orgId).invoice.findUnique({
    where: { id: invoiceId },
    select: {
      id: true,
      publicId: true,
      number: true,
      status: true,
      currency: true,
      vatBps: true,
      issueDate: true,
      dueDate: true,
      paidAt: true,
      sentAt: true,
      lastEmailedAt: true,
      emailCount: true,
      paymentNote: true,
      notes: true,
      clientId: true,
      client: {
        select: {
          id: true,
          name: true,
          email: true,
          phone: true,
          address: true,
          vatNumber: true,
        },
      },
      items: {
        orderBy: { position: "asc" },
        select: { id: true, description: true, quantity: true, unitAmount: true, position: true },
      },
    },
  });
  return invoice as InvoiceView | null;
}

/**
 * Fetches a paginated, sorted, searchable and status-filtered list of invoices
 * for the caller's org. Line items are fetched in the same query (no N+1).
 */
export async function getInvoicesForOrg(
  ctx: OrgAccessSuccess,
  filters: InvoiceListFilters = {}
): Promise<InvoiceListResult> {
  const orgId = ctx.org.id;
  const pageSize = Math.max(1, Math.min(filters.pageSize ?? DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE));
  let page = Math.max(1, filters.page ?? 1);
  const search = (filters.q ?? "").trim().slice(0, MAX_SEARCH_LENGTH);
  const sortField = filters.sort === "issue" ? "issueDate" : filters.sort === "due" ? "dueDate" : "number";
  const sortDir = filters.dir === "asc" ? "asc" : "desc";

  const where: Record<string, unknown> = { orgId };
  if (search) {
    const or: Record<string, unknown>[] = [
      { client: { name: { contains: search, mode: "insensitive" } } },
    ];
    const numMatch = search.match(/\d+/);
    if (numMatch) {
      or.push({ number: parseInt(numMatch[0], 10) });
    }
    where.OR = or;
  }

  if (filters.status === "overdue") {
    // Computed OVERDUE: SENT invoices whose due date is in the past. Never
    // filter on a stored OVERDUE value (it isn't stored).
    where.status = "SENT";
    where.dueDate = { lt: startOfTodayUTC() };
  } else if (filters.status && filters.status !== "all") {
    where.status = filters.status.toUpperCase();
  }

  const total = (await tenantDb(orgId).invoice.count({ where })) as number;
  const pageCount = Math.ceil(total / pageSize) || 1;
  page = Math.min(page, pageCount);

  const invoices = (await tenantDb(orgId).invoice.findMany({
    where,
    orderBy: { [sortField]: sortDir },
    skip: (page - 1) * pageSize,
    take: pageSize,
    select: {
      id: true,
      publicId: true,
      number: true,
      status: true,
      currency: true,
      vatBps: true,
      issueDate: true,
      dueDate: true,
      client: { select: { id: true, name: true, email: true } },
      items: { select: { id: true, invoiceId: true, quantity: true, unitAmount: true } },
    },
  })) as InvoiceListItem[];

  return {
    invoices,
    total,
    page,
    pageSize,
    pageCount,
  };
}
