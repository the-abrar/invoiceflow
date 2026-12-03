"use server";

// src/app/dashboard/[orgSlug]/invoices/actions.ts
// Guarded server actions for invoices. Every action scopes data through
// tenantDb(ctx.org.id); the org id never comes from form data. Totals are
// always recomputed server-side from quantity and unitAmount; the client is
// never trusted for subtotal/VAT/total.

import { randomBytes } from "crypto";
import { requireOrgAction } from "@/lib/tenant";
import { tenantDb } from "@/lib/tenant-db";
import { db } from "@/lib/db";
import { consumeInvoiceQuota, QuotaExceededError } from "@/lib/plan-limits";
import { isDemoOrg } from "@/lib/demo-safety";
import {
  parseInvoiceFormData,
  validateInvoiceFormData,
} from "@/lib/validators/invoice";
import { parseDateOnly } from "@/lib/money";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

export type InvoiceActionState = {
  fieldErrors?: Record<string, string[]>;
  message?: string;
  error?: "UNAUTHENTICATED" | "NOT_FOUND" | "FORBIDDEN" | "NOT_EDITABLE" | "NOT_DELETABLE" | "LIMIT_REACHED";
  ok?: boolean;
  invoiceId?: string;
  // LIMIT_REACHED payload
  used?: number;
  limit?: number | null;
  resetsOn?: Date;
  canUpgrade?: boolean;
};

const ERROR_MESSAGE: Record<string, string> = {
  UNAUTHENTICATED: "Please sign in to manage invoices.",
  NOT_FOUND: "Invoice not found.",
  FORBIDDEN: "You don't have permission to manage invoices in this organization.",
};

function isPrismaErrorCode(error: unknown, code: string): boolean {
  return (
    error != null &&
    typeof error === "object" &&
    "code" in error &&
    (error as Record<string, unknown>).code === code
  );
}

function fieldErrorsFromResult(
  result: { ok: false; fieldErrors: Record<string, string[]> }
): Record<string, string[]> {
  return result.fieldErrors;
}

/**
 * Creates an invoice (invoice:write). The org id comes from requireOrgAction,
 * never from form data. A forged number/status/publicId/orgId is ignored.
 *
 * Allocated inside a single transaction: the per-org `nextInvoiceNumber`
 * counter on `Organization` is incremented atomically (raw org write - the
 * only tenant-adjacent raw-db write; orgId comes from the guard), then the
 * Invoice + its items are created with that number. Totals are recomputed
 * server-side.
 */
export async function createInvoiceAction(
  orgSlug: string,
  prevState: InvoiceActionState | null | undefined,
  formData: FormData
): Promise<InvoiceActionState> {
  const guard = await requireOrgAction(orgSlug, "invoice:write");
  if (!guard.ok) {
    return { ok: false, error: guard.error, message: ERROR_MESSAGE[guard.error] };
  }

  const orgId = guard.ctx.org.id;

  // Demo data limit: max 200 invoices per demo workspace.
  if (isDemoOrg(guard.ctx.org)) {
    const invoiceCount = (await tenantDb(orgId).invoice.count()) as unknown as number;
    if (invoiceCount >= 200) {
      return { ok: false, message: "Demo data limit reached: this demo workspace allows up to 200 invoices." };
    }
  }

  const parsed = parseInvoiceFormData(formData);
  if (!parsed.ok) {
    return { fieldErrors: fieldErrorsFromResult(parsed) };
  }
  const validated = validateInvoiceFormData(parsed.data);
  if (!validated.ok) {
    return { fieldErrors: fieldErrorsFromResult(validated) };
  }
  const data = validated.data;

  // The client may only send the org SLUG (URL) and form fields; the client
  // row is re-checked server-side so a foreign key alone never attaches
  // another org's client.
  const client = await tenantDb(orgId).client.findUnique({
    where: { id: data.clientId },
    select: { id: true },
  });
  if (!client) {
    return { fieldErrors: { clientId: ["Client not found"] } };
  }

  const issueDate = parseDateOnly(data.issueDate)!;
  const dueDate = parseDateOnly(data.dueDate)!;

  let invoiceId: string;
  try {
    invoiceId = await db.$transaction(
      async (tx) => {
        // Atomic per-org invoice number counter. The raw Organization write is
        // intentional: it is the only place Day 7 writes outside tenantDb, and
        // orgId always comes from the guard result. The update row-locks the
        // Organization row, which serializes concurrent creates for the same org.
        const org = await tx.organization.update({
          where: { id: orgId },
          data: { nextInvoiceNumber: { increment: 1 } },
          select: { nextInvoiceNumber: true, plan: true },
        });
        const number = org.nextInvoiceNumber - 1;
        const plan = org.plan as "FREE" | "PRO";

        // Consume one invoice quota slot inside the same transaction. For FREE
        // orgs this throws QuotaExceededError when the limit is reached, rolling
        // back the whole transaction (the number counter is not burned).
        await consumeInvoiceQuota(tx, { orgId, plan });

      const created = (await tenantDb(orgId, tx).invoice.create({
        data: {
          clientId: data.clientId,
          number,
          status: "DRAFT",
          currency: data.currency,
          vatBps: data.vatBps,
          issueDate,
          dueDate,
          notes: data.notes ?? null,
          items: {
            create: data.items.map((item, position) => ({
              description: item.description,
              quantity: item.quantity,
              unitAmount: item.unitAmount,
              position,
            })),
          },
        },
        select: { id: true },
      })) as { id: string };

      // Record the CREATED event in the same transaction so every invoice has
      // an audit trail from the moment it is created.
      await tenantDb(orgId, tx).invoiceEvent.create({
        data: {
          orgId,
          invoiceId: created.id,
          type: "CREATED",
          actorUserId: guard.ctx.userId,
          meta: {},
        },
      });

      return created.id;
    },
    { timeout: 30000 },
  );
  } catch (error) {
    if (error instanceof QuotaExceededError) {
      return {
        ok: false,
        error: "LIMIT_REACHED",
        used: error.used,
        limit: error.limit,
        resetsOn: error.resetsOn,
        canUpgrade: guard.ctx.role === "OWNER",
      };
    }
    if (isPrismaErrorCode(error, "P2002")) {
      return { message: "Could not allocate an invoice number, please try again." };
    }
    throw error;
  }

  revalidatePath(`/dashboard/${orgSlug}/invoices`);
  redirect(`/dashboard/${orgSlug}/invoices/${invoiceId}?created=1`);
}

/**
 * Updates an invoice (invoice:write). Only DRAFT invoices are editable. Loads
 * via tenantDb first so a missing or cross-org invoice id returns NOT_FOUND.
 * Replaces all items atomically and conditionally updates the invoice header
 * (status = DRAFT) so a concurrent status change cannot be overwritten.
 */
export async function updateInvoiceAction(
  orgSlug: string,
  invoiceId: string,
  prevState: InvoiceActionState | null | undefined,
  formData: FormData
): Promise<InvoiceActionState> {
  const guard = await requireOrgAction(orgSlug, "invoice:write");
  if (!guard.ok) {
    return { ok: false, error: guard.error, message: ERROR_MESSAGE[guard.error] };
  }

  const orgId = guard.ctx.org.id;

  const existing = (await tenantDb(orgId).invoice.findUnique({
    where: { id: invoiceId },
    select: { id: true, status: true },
  })) as { id: string; status: string } | null;
  if (!existing) {
    return { ok: false, error: "NOT_FOUND", message: ERROR_MESSAGE.NOT_FOUND };
  }
  if (existing.status !== "DRAFT") {
    return { ok: false, error: "NOT_EDITABLE", message: "Only draft invoices can be edited." };
  }

  const parsed = parseInvoiceFormData(formData);
  if (!parsed.ok) {
    return { fieldErrors: fieldErrorsFromResult(parsed) };
  }
  const validated = validateInvoiceFormData(parsed.data);
  if (!validated.ok) {
    return { fieldErrors: fieldErrorsFromResult(validated) };
  }
  const data = validated.data;

  const client = await tenantDb(orgId).client.findUnique({
    where: { id: data.clientId },
    select: { id: true },
  });
  if (!client) {
    return { fieldErrors: { clientId: ["Client not found"] } };
  }

  const issueDate = parseDateOnly(data.issueDate)!;
  const dueDate = parseDateOnly(data.dueDate)!;

  let saved = false;
  try {
    const result = await db.$transaction(async (tx) => {
      // Replace all items atomically.
      await tenantDb(orgId, tx).invoiceItem.deleteMany({ where: { invoiceId } });
      await tenantDb(orgId, tx).invoiceItem.createMany({
        data: data.items.map((item, position) => ({
          invoiceId,
          description: item.description,
          quantity: item.quantity,
          unitAmount: item.unitAmount,
          position,
        })),
      });
      // Conditional header update: a concurrent status change (e.g. to SENT)
      // must not be overwritten by an edit. count 0 => NOT_EDITABLE.
      const updated = await tx.invoice.updateMany({
        where: { id: invoiceId, status: "DRAFT" },
        data: {
          clientId: data.clientId,
          currency: data.currency,
          vatBps: data.vatBps,
          issueDate,
          dueDate,
          notes: data.notes ?? null,
        },
      });
      return updated;
    });
    saved = (result as { count: number }).count === 1;
  } catch (error) {
    if (isPrismaErrorCode(error, "P2002")) {
      return { message: "Could not save the invoice, please try again." };
    }
    throw error;
  }

  if (!saved) {
    return { ok: false, error: "NOT_EDITABLE", message: "This invoice can no longer be edited." };
  }

  revalidatePath(`/dashboard/${orgSlug}/invoices`);
  revalidatePath(`/dashboard/${orgSlug}/invoices/${invoiceId}`);
  return { ok: true, message: "Invoice updated" };
}

/**
 * Deletes an invoice (invoice:delete, OWNER only). Only DRAFT invoices can be
 * deleted. Conditional deleteMany for race safety; items cascade.
 */
export async function deleteInvoiceAction(
  orgSlug: string,
  invoiceId: string
): Promise<{
  ok: boolean;
  error?: "UNAUTHENTICATED" | "NOT_FOUND" | "FORBIDDEN" | "NOT_DELETABLE";
  message?: string;
}> {
  const guard = await requireOrgAction(orgSlug, "invoice:delete");
  if (!guard.ok) {
    return { ok: false, error: guard.error, message: ERROR_MESSAGE[guard.error] };
  }

  const orgId = guard.ctx.org.id;

  const existing = (await tenantDb(orgId).invoice.findUnique({
    where: { id: invoiceId },
    select: { id: true, status: true },
  })) as { id: string; status: string } | null;
  if (!existing) {
    return { ok: false, error: "NOT_FOUND", message: ERROR_MESSAGE.NOT_FOUND };
  }
  if (existing.status !== "DRAFT") {
    return { ok: false, error: "NOT_DELETABLE", message: "Only draft invoices can be deleted." };
  }

  const result = await tenantDb(orgId).invoice.deleteMany({
    where: { id: invoiceId, status: "DRAFT" },
  });
  if ((result as { count: number }).count === 0) {
    return { ok: false, error: "NOT_DELETABLE", message: "This invoice can no longer be deleted." };
  }

  revalidatePath(`/dashboard/${orgSlug}/invoices`);
  return { ok: true, message: "Invoice deleted" };
}

/**
 * Rotates an invoice's public share link (invoice:rotate-link, OWNER only).
 * Generates a new unguessable publicId and writes a LINK_ROTATED event.
 * The old link stops working immediately.
 */
export async function rotatePublicLinkAction(
  orgSlug: string,
  invoiceId: string
): Promise<{
  ok: boolean;
  error?: "UNAUTHENTICATED" | "NOT_FOUND" | "FORBIDDEN";
  message?: string;
  publicId?: string;
}> {
  const guard = await requireOrgAction(orgSlug, "invoice:rotate-link");
  if (!guard.ok) {
    return { ok: false, error: guard.error };
  }

  const orgId = guard.ctx.org.id;

  const existing = (await tenantDb(orgId).invoice.findUnique({
    where: { id: invoiceId },
    select: { id: true, publicId: true },
  })) as { id: string; publicId: string } | null;
  if (!existing) {
    return { ok: false, error: "NOT_FOUND", message: "Invoice not found." };
  }

  // 64 hex chars = 32 random bytes (~256-bit entropy).
  const newPublicId = randomBytes(32).toString("hex");

  const updated = await tenantDb(orgId).invoice.update({
    where: { id: invoiceId },
    data: { publicId: newPublicId },
    select: { publicId: true },
  }) as { publicId: string };

  await tenantDb(orgId).invoiceEvent.create({
    data: {
      orgId,
      invoiceId,
      type: "LINK_ROTATED",
      actorUserId: guard.ctx.userId,
      meta: { rotatedAt: new Date().toISOString() },
    },
  });

  revalidatePath(`/dashboard/${orgSlug}/invoices`);
  revalidatePath(`/dashboard/${orgSlug}/invoices/${invoiceId}`);
  return { ok: true, publicId: updated.publicId };
}
