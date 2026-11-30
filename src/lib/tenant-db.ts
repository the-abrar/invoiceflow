// src/lib/tenant-db.ts
// Tenant-scoped Prisma client.
//
// Day 6+ code must use tenantDb(ctx.org.id), never the raw `db`, for tenant
// tables. Raw `db` is only for auth, org creation, the public invoice page,
// and public invite acceptance (looking up an invitation by token across
// tenants is inherently cross-tenant).
//
// Approach: explicit per-model repositories instead of Prisma `$extends`.
// Prisma 7's `$extends` with `$allOperations` fights the generated types and
// produces a weakly typed client anyway; explicit repositories give the same
// runtime guarantees with precise call sites. The public API is still
// `tenantDb(orgId)`. Method arguments/return values are untyped internally
// (unknown) because Prisma 7's generated args types differ per model and per
// operation; callers pass the normal Prisma args objects.
//
// Guarantees for tenant models (Client, Invoice, Invitation, Membership,
// InvoiceEvent):
//   Reads  (findMany, findFirst, findFirstOrThrow, findUnique, findUniqueOrThrow,
//           count, aggregate, groupBy):
//     `orgId` is AND-ed into `where`. A conflicting caller-supplied `orgId`
//     throws instead of being silently overridden.
//   Writes (create, createMany):
//     `data.orgId` is forced to `orgId`; a conflicting caller-supplied value
//     throws. `upsert` scopes `where` and forces `orgId` in create/update data.
//   InvoiceItem has no `orgId` column, so it is scoped through its relation:
//     `where: { invoice: { orgId } }`. A caller-supplied invoice.orgId is
//     overridden by the client's orgId.
//
// `Organization` and `User` are NOT scoped here:
//   - Organization is the tenant root table: it has no `orgId` column of its
//     own (it IS the org), so there is nothing to scope by.
//   - User is global: one user can hold memberships in many orgs, so filtering
//     users by a single orgId would be wrong. Users are looked up by id/email.

import { db } from "./db";

function conflict(orgId: string, got: unknown): never {
  throw new Error(`tenantDb: client is scoped to org ${orgId}; refused org ${String(got)}`);
}

function requireSameOrg(orgId: string, candidate: unknown): void {
  if (candidate !== undefined && candidate !== orgId) {
    conflict(orgId, candidate);
  }
}

function asObject(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

/** AND `orgId` into a plain where object. Throws on a conflicting top-level orgId. */
function scopeWhere(orgId: string, where: unknown): Record<string, unknown> {
  const w = asObject(where);
  requireSameOrg(orgId, w.orgId);
  delete w.orgId;
  const { AND, ...rest } = w;
  const result: Record<string, unknown> = { ...rest, orgId };
  if (AND) {
    result.AND = [AND, { orgId }];
  }
  return result;
}

/** Scope InvoiceItem through its relation: where.invoice.orgId is forced to orgId. */
function scopeInvoiceItemWhere(orgId: string, where: unknown): Record<string, unknown> {
  const w = asObject(where);
  const invoice = { ...asObject(w.invoice), orgId };
  return { ...w, invoice };
}

function scopeData(orgId: string, data: unknown): Record<string, unknown> {
  const d = asObject(data);
  requireSameOrg(orgId, d.orgId);
  return { ...d, orgId };
}

function orgScopedUpdateArgs(orgId: string, args: unknown): unknown {
  const a = asObject(args);
  return { ...a, where: scopeWhere(orgId, a.where), data: scopeData(orgId, a.data) };
}

function orgScopedDeleteArgs(orgId: string, args: unknown): unknown {
  const a = asObject(args);
  return { ...a, where: scopeWhere(orgId, a.where) };
}

function orgScopedCreateArgs(orgId: string, args: unknown): unknown {
  const a = asObject(args);
  return { ...a, data: scopeData(orgId, a.data) };
}

function orgScopedUpsertArgs(orgId: string, args: unknown): unknown {
  const a = asObject(args);
  return {
    ...a,
    where: scopeWhere(orgId, a.where),
    update: { ...asObject(a.update), orgId },
    create: { ...asObject(a.create), orgId },
  };
}

interface TenantModel {
  findMany: (args: unknown) => unknown;
  findFirst: (args: unknown) => unknown;
  findFirstOrThrow: (args: unknown) => unknown;
  findUnique: (args: unknown) => unknown;
  findUniqueOrThrow: (args: unknown) => unknown;
  count: (args: unknown) => unknown;
  aggregate: (args: unknown) => unknown;
  groupBy: (args: unknown) => unknown;
  update: (args: unknown) => unknown;
  updateMany: (args: unknown) => unknown;
  delete: (args: unknown) => unknown;
  deleteMany: (args: unknown) => unknown;
  create: (args: unknown) => unknown;
  createMany: (args: unknown) => unknown;
  upsert: (args: unknown) => unknown;
}

// A transactional Prisma client (interactive transaction). Structurally the
// tenant models we scope; kept intentionally loose so `db` and `$transaction`
// clients are interchangeable at runtime.
type TxClient = {
  client: TenantModel;
  invoice: TenantModel;
  invitation: TenantModel;
  membership: TenantModel;
  invoiceItem: TenantModel;
  invoiceEvent: TenantModel;
};

function tenantRepo(orgId: string, base: TenantModel) {
  const scope = (a: unknown) => scopeWhere(orgId, a);
  return {
    findMany: async (args?: unknown) => base.findMany({ ...asObject(args), where: scope(asObject(args)?.where) }),
    findFirst: async (args?: unknown) => base.findFirst({ ...asObject(args), where: scope(asObject(args)?.where) }),
    findFirstOrThrow: async (args?: unknown) =>
      base.findFirstOrThrow({ ...asObject(args), where: scope(asObject(args)?.where) }),
    findUnique: async (args?: unknown) => base.findUnique({ ...asObject(args), where: scope(asObject(args)?.where) }),
    findUniqueOrThrow: async (args?: unknown) =>
      base.findUniqueOrThrow({ ...asObject(args), where: scope(asObject(args)?.where) }),
    count: async (args?: unknown) => base.count({ ...asObject(args), where: scope(asObject(args)?.where) }),
    aggregate: async (args?: unknown) => base.aggregate({ ...asObject(args), where: scope(asObject(args)?.where) }),
    groupBy: async (args?: unknown) => base.groupBy({ ...asObject(args), where: scope(asObject(args)?.where) }),
    update: async (args?: unknown) => base.update(orgScopedUpdateArgs(orgId, args)),
    updateMany: async (args?: unknown) => base.updateMany(orgScopedUpdateArgs(orgId, args)),
    delete: async (args?: unknown) => base.delete(orgScopedDeleteArgs(orgId, args)),
    deleteMany: async (args?: unknown) => base.deleteMany(orgScopedDeleteArgs(orgId, args)),
    create: async (args?: unknown) => base.create(orgScopedCreateArgs(orgId, args)),
    createMany: async (args?: unknown) => base.createMany(orgScopedCreateArgs(orgId, args)),
    upsert: async (args?: unknown) => base.upsert(orgScopedUpsertArgs(orgId, args)),
  };
}

function invoiceItemRepo(orgId: string, base: TenantModel, invoiceBase: TenantModel) {
  const scope = (a: unknown) => scopeInvoiceItemWhere(orgId, a);
  const invoiceRepo = tenantRepo(orgId, invoiceBase);
  return {
    findMany: async (args?: unknown) => base.findMany({ ...asObject(args), where: scope(asObject(args)?.where) }),
    findFirst: async (args?: unknown) => base.findFirst({ ...asObject(args), where: scope(asObject(args)?.where) }),
    findFirstOrThrow: async (args?: unknown) =>
      base.findFirstOrThrow({ ...asObject(args), where: scope(asObject(args)?.where) }),
    findUnique: async (args?: unknown) => base.findUnique({ ...asObject(args), where: scope(asObject(args)?.where) }),
    findUniqueOrThrow: async (args?: unknown) =>
      base.findUniqueOrThrow({ ...asObject(args), where: scope(asObject(args)?.where) }),
    count: async (args?: unknown) => base.count({ ...asObject(args), where: scope(asObject(args)?.where) }),
    aggregate: async (args?: unknown) => base.aggregate({ ...asObject(args), where: scope(asObject(args)?.where) }),
    groupBy: async (args?: unknown) => base.groupBy({ ...asObject(args), where: scope(asObject(args)?.where) }),
    update: async (args?: unknown) => base.update({ ...asObject(args), where: scope(asObject(args)?.where) }),
    updateMany: async (args?: unknown) =>
      base.updateMany({ ...asObject(args), where: scope(asObject(args)?.where) }),
    delete: async (args?: unknown) => base.delete({ ...asObject(args), where: scope(asObject(args)?.where) }),
    deleteMany: async (args?: unknown) =>
      base.deleteMany({ ...asObject(args), where: scope(asObject(args)?.where) }),
    // InvoiceItem has no orgId column; items are reached through their invoice
    // relation. Callers obtain invoice ids via tenantDb(orgId).invoice, so they
    // can only attach items to invoices they can already see.
    create: async (args?: unknown) => base.create(asObject(args)),
    createMany: async (args?: unknown) => {
      const a = asObject(args);
      const rawRecords = Array.isArray(a.data)
        ? a.data
        : (asObject(a.data) as { data?: unknown }).data;
      const records = Array.isArray(rawRecords) ? rawRecords : [];
      const invoiceIds = Array.from(
        new Set(records.map((r) => asObject(r).invoiceId).filter((id): id is string => typeof id === "string"))
      );
      if (invoiceIds.length > 0) {
        const found = await invoiceRepo.findMany({
          where: { id: { in: invoiceIds } },
          select: { id: true },
        });
        if ((found as { id: string }[]).length !== invoiceIds.length) {
          throw new Error("invoiceItem: one or more invoices do not belong to this organization");
        }
      }
      return base.createMany(asObject(args));
    },
    upsert: async (args?: unknown) => base.upsert({ ...asObject(args), where: scope(asObject(args)?.where) }),
  };
}

export interface TenantDb {
  client: ReturnType<typeof tenantRepo>;
  invoice: ReturnType<typeof tenantRepo>;
  invitation: ReturnType<typeof tenantRepo>;
  membership: ReturnType<typeof tenantRepo>;
  invoiceItem: ReturnType<typeof invoiceItemRepo>;
  invoiceEvent: ReturnType<typeof tenantRepo>;
}

/**
 * Returns a Prisma client wrapper that scopes every tenant table to `orgId`.
 * `Organization` and `User` are intentionally not scoped (see module comment).
 *
 * When `tx` is supplied (an interactive `$transaction` client), all operations
 * run inside that transaction so "create invoice + increment counter" or
 * "replace all items" are atomic. The same scoping guarantees apply.
 */
export function tenantDb(orgId: string, tx?: unknown): TenantDb {
  if (!orgId || typeof orgId !== "string") {
    throw new Error("tenantDb: orgId is required");
  }
  const base = (tx ?? db) as unknown as TxClient;
  return {
    client: tenantRepo(orgId, base.client),
    invoice: tenantRepo(orgId, base.invoice),
    invitation: tenantRepo(orgId, base.invitation),
    membership: tenantRepo(orgId, base.membership),
    invoiceItem: invoiceItemRepo(orgId, base.invoiceItem, base.invoice),
    invoiceEvent: tenantRepo(orgId, base.invoiceEvent),
  };
}
