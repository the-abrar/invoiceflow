// src/app/dashboard/[orgSlug]/clients/loader.ts
// Testable tenant-scoped loaders for clients. The org id always comes from
// the guard result (ctx.org.id), never from the caller's arguments.

import { tenantDb } from "@/lib/tenant-db";
import type { OrgAccessSuccess } from "@/lib/tenant";

export interface ClientListFilters {
  q?: string;
  page?: number;
  pageSize?: number;
  sort?: "name" | "created";
  dir?: "asc" | "desc";
}

export interface ClientListResult {
  clients: {
    id: string;
    name: string;
    email: string;
    phone: string | null;
    createdAt: Date;
    invoiceCount: number;
  }[];
  total: number;
  page: number;
  pageSize: number;
  pageCount: number;
}

const DEFAULT_PAGE_SIZE = 10;
const MAX_PAGE_SIZE = 100;
const MAX_SEARCH_LENGTH = 100;

/**
 * Fetches a single client scoped to the caller's org. Returns null when the
 * client does not exist or belongs to another org (tenantDb forces the orgId
 * into the where clause).
 */
export async function getClientForOrg(
  ctx: OrgAccessSuccess,
  id: string
): Promise<{
  id: string;
  name: string;
  email: string;
  phone: string | null;
  vatNumber: string | null;
  address: string | null;
  notes: string | null;
  createdAt: Date;
  updatedAt: Date;
  invoiceCount: number;
} | null> {
  return (await tenantDb(ctx.org.id).client.findUnique({
    where: { id },
    select: {
      id: true,
      name: true,
      email: true,
      phone: true,
      vatNumber: true,
      address: true,
      notes: true,
      createdAt: true,
      updatedAt: true,
      _count: { select: { invoices: true } },
    },
  })) as { id: string; name: string; email: string; phone: string | null; vatNumber: string | null; address: string | null; notes: string | null; createdAt: Date; updatedAt: Date; invoiceCount: number } | null;
}

/**
 * Fetches a paginated, sorted, searchable list of clients for the caller's
 * org. Page is clamped to the valid range. Search matches name or email
 * case-insensitively.
 */
export async function getClientsForOrg(
  ctx: OrgAccessSuccess,
  filters: ClientListFilters = {}
): Promise<ClientListResult> {
  const orgId = ctx.org.id;
  const pageSize = Math.max(1, Math.min(filters.pageSize ?? DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE));
  let page = Math.max(1, filters.page ?? 1);
  const search = (filters.q ?? "").trim().slice(0, MAX_SEARCH_LENGTH);
  const sortField = filters.sort === "created" ? "createdAt" : "name";
  const sortDir = filters.dir === "desc" ? "desc" : "asc";

  const where: Record<string, unknown> = { orgId };
  if (search) {
    where.OR = [
      { name: { contains: search, mode: "insensitive" } },
      { email: { contains: search, mode: "insensitive" } },
    ];
  }

  const total = (await tenantDb(orgId).client.count({ where })) as number;
  const pageCount = Math.ceil(total / pageSize) || 1;
  page = Math.min(page, pageCount);

  const clients = (await tenantDb(orgId).client.findMany({
    where,
    orderBy: { [sortField]: sortDir },
    skip: (page - 1) * pageSize,
    take: pageSize,
    select: {
      id: true,
      name: true,
      email: true,
      phone: true,
      createdAt: true,
      _count: { select: { invoices: true } },
    },
  })) as {
    id: string;
    name: string;
    email: string;
    phone: string | null;
    createdAt: Date;
    _count: { invoices: number };
  }[];

  return {
    clients: clients.map((c) => ({
      id: c.id,
      name: c.name,
      email: c.email,
      phone: c.phone,
      createdAt: c.createdAt,
      invoiceCount: c._count.invoices,
    })),
    total,
    page,
    pageSize,
    pageCount,
  };
}
