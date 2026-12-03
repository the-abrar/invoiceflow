"use server";

// src/app/dashboard/[orgSlug]/invoices/status-actions.ts
// Server actions for the invoice status lifecycle: send, resend email, mark
// paid, revert. Every action scopes data through tenantDb(ctx.org.id); the org
// id always comes from requireOrgAction, never from form data. The recipient
// email is always the stored client email loaded server-side (never accepted
// from the form), and amounts are recomputed server-side with calcTotals.

import { requireOrgAction } from "@/lib/tenant";
import { getSessionUser } from "@/lib/session";
import { tenantDb } from "@/lib/tenant-db";
import { db } from "@/lib/db";
import { revalidatePath } from "next/cache";
import { sendInvoiceEmail } from "@/lib/email";
import { calcTotals, formatInvoiceNumber, type Currency } from "@/lib/money";
import {
  sendInvoiceTransition,
  markInvoicePaid,
  revertToSent,
} from "@/lib/invoice-status";
import {
  validateSendFormData,
  validateMarkPaidFormData,
  isValidEmail,
} from "@/lib/validators/status";
import { isDemoOrg } from "@/lib/demo-safety";

const RATE_LIMIT_WINDOW_MS = 60 * 1000;
const MAX_EMAIL_COUNT = 10;

export type StatusActionState = {
  fieldErrors?: Record<string, string[]>;
  message?: string;
  error?:
    | "UNAUTHENTICATED"
    | "NOT_FOUND"
    | "FORBIDDEN"
    | "NOT_SENDABLE"
    | "STALE_STATUS"
    | "EMAIL_FAILED"
    | "RATE_LIMITED";
  ok?: boolean;
  alreadyPaid?: boolean;
  canMarkSentAnyway?: boolean;
  invoiceId?: string;
};

const ERROR_MESSAGE: Record<string, string> = {
  UNAUTHENTICATED: "Please sign in to manage invoices.",
  NOT_FOUND: "Invoice not found.",
  FORBIDDEN: "You don't have permission to manage invoices in this organization.",
  NOT_SENDABLE: "This invoice cannot be sent.",
  STALE_STATUS: "This invoice was just updated, please refresh.",
  EMAIL_FAILED: "The email could not be sent.",
  RATE_LIMITED: "Please wait a minute before sending again.",
};

function maskEmail(email: string): string {
  const at = email.indexOf("@");
  if (at <= 1) return "***@hidden";
  return `${email[0]}***@${email.slice(at + 1)}`;
}

interface LoadedInvoice {
  id: string;
  number: number;
  status: string;
  emailCount: number;
  lastEmailedAt: Date | null;
  sentAt: Date | null;
  dueDate: Date;
  issueDate: Date;
  currency: string;
  vatBps: number;
  client: { id: string; name: string; email: string } | null;
  items: { id: string; description: string; quantity: number; unitAmount: number }[];
}

async function loadInvoiceForSend(orgId: string, invoiceId: string): Promise<LoadedInvoice | null> {
  const invoice = (await tenantDb(orgId).invoice.findUnique({
    where: { id: invoiceId },
    select: {
      id: true,
      number: true,
      status: true,
      emailCount: true,
      lastEmailedAt: true,
      sentAt: true,
      dueDate: true,
      issueDate: true,
      currency: true,
      vatBps: true,
      client: { select: { id: true, name: true, email: true } },
      items: { select: { id: true, description: true, quantity: true, unitAmount: true } },
    },
  })) as LoadedInvoice | null;
  return invoice;
}

async function senderEmail(): Promise<string> {
  const session = await getSessionUser();
  if (session.kind === "authenticated") {
    return session.user.email;
  }
  return "";
}

function invoiceEmailInput(
  orgName: string,
  replyTo: string,
  invoice: LoadedInvoice,
  totals: { subtotal: number; vat: number; total: number },
  message: string | null
): Parameters<typeof sendInvoiceEmail>[0] {
  const currency = invoice.currency as Currency;
  return {
    to: invoice.client!.email,
    fromName: orgName,
    replyTo,
    orgName,
    invoiceNumber: formatInvoiceNumber(invoice.number),
    issueDate: invoice.issueDate.toISOString().slice(0, 10),
    dueDate: invoice.dueDate.toISOString().slice(0, 10),
    currency,
    items: invoice.items.map((it) => ({
      description: it.description,
      quantity: it.quantity,
      unitAmount: it.unitAmount,
      lineTotal: it.quantity * it.unitAmount,
    })),
    subtotal: totals.subtotal,
    vat: totals.vat,
    total: totals.total,
    notes: null,
    message,
  };
}

/**
 * Send a DRAFT invoice. Optionally emails it to the stored client address.
 */
export async function sendInvoiceAction(
  orgSlug: string,
  invoiceId: string,
  prevState: StatusActionState | null | undefined,
  formData: FormData
): Promise<StatusActionState> {
  const guard = await requireOrgAction(orgSlug, "invoice:send");
  if (!guard.ok) {
    return { ok: false, error: guard.error, message: ERROR_MESSAGE[guard.error] };
  }
  const orgId = guard.ctx.org.id;
  const userId = guard.ctx.userId;

  const parsed = validateSendFormData(formData);
  if (!parsed.ok) {
    return { fieldErrors: parsed.fieldErrors };
  }
  const { sendEmail, message, markSentAnyway } = parsed.data;

  const invoice = await loadInvoiceForSend(orgId, invoiceId);
  if (!invoice) {
    return { ok: false, error: "NOT_FOUND", message: ERROR_MESSAGE.NOT_FOUND };
  }
  if (invoice.status !== "DRAFT") {
    return { ok: false, error: "NOT_SENDABLE", message: ERROR_MESSAGE.NOT_SENDABLE };
  }
  if (invoice.items.length === 0 || calcTotals(invoice.items, invoice.vatBps).subtotal <= 0) {
    return {
      ok: false,
      error: "NOT_SENDABLE",
      message: "The invoice must have at least one line item with a total greater than zero.",
    };
  }

  const now = new Date();
  const totals = calcTotals(invoice.items, invoice.vatBps);
  const emailOn = sendEmail && !markSentAnyway;

  const isDemo = isDemoOrg(guard.ctx.org);

  if (emailOn) {
    if (!invoice.client || !isValidEmail(invoice.client.email)) {
      return { fieldErrors: { sendEmail: ["Client email is required to send by email"] } };
    }
    if (invoice.lastEmailedAt && Date.now() - invoice.lastEmailedAt.getTime() < RATE_LIMIT_WINDOW_MS) {
      return { ok: false, error: "RATE_LIMITED", message: ERROR_MESSAGE.RATE_LIMITED };
    }
    if (invoice.emailCount >= MAX_EMAIL_COUNT) {
      return { ok: false, error: "RATE_LIMITED", message: "This invoice has reached its email limit." };
    }

    if (!isDemo) {
      const replyTo = await senderEmail();
      const emailResult = await sendInvoiceEmail(
        invoiceEmailInput(guard.ctx.org.name, replyTo, invoice, totals, message)
      );

      if (!emailResult.ok) {
        await tenantDb(orgId).invoiceEvent.create({
          data: {
            orgId,
            invoiceId,
            type: "EMAIL_FAILED",
            actorUserId: userId,
            meta: { to: maskEmail(invoice.client.email), reason: emailResult.error },
          },
        });
        return {
          ok: false,
          error: "EMAIL_FAILED",
          canMarkSentAnyway: true,
          message: `The email could not be sent: ${emailResult.error}`,
        };
      }
    }

    let transitionOk = false;
    try {
      transitionOk = (await db.$transaction(async (tx) => {
        const transition = await sendInvoiceTransition(tx, guard.ctx, invoiceId, { emailed: true, now });
        if (!transition.ok) {
          return false;
        }
        await tenantDb(orgId, tx).invoiceEvent.create({
          data: {
            orgId,
            invoiceId,
            type: "EMAIL_SENT",
            actorUserId: userId,
            meta: { to: invoice.client!.email },
          },
        });
        return true;
      })) as boolean;
    } catch {
      return { ok: false, error: "STALE_STATUS", message: ERROR_MESSAGE.STALE_STATUS };
    }
    if (!transitionOk) {
      return { ok: false, error: "STALE_STATUS", message: ERROR_MESSAGE.STALE_STATUS };
    }

    revalidatePath(`/dashboard/${orgSlug}/invoices`);
    revalidatePath(`/dashboard/${orgSlug}/invoices/${invoiceId}`);
    return {
      ok: true,
      message: isDemo ? "Demo mode: no real email is sent" : "Invoice sent",
      invoiceId,
    };
  }

  // No email: just transition DRAFT -> SENT (also used by "Mark as sent anyway").
  let transitionOk = false;
  try {
    transitionOk = (await db.$transaction(async (tx) => {
      return (await sendInvoiceTransition(tx, guard.ctx, invoiceId, { emailed: false, now })).ok;
    })) as boolean;
  } catch {
    return { ok: false, error: "STALE_STATUS", message: ERROR_MESSAGE.STALE_STATUS };
  }
  if (!transitionOk) {
    return { ok: false, error: "STALE_STATUS", message: ERROR_MESSAGE.STALE_STATUS };
  }

  revalidatePath(`/dashboard/${orgSlug}/invoices`);
  revalidatePath(`/dashboard/${orgSlug}/invoices/${invoiceId}`);
  return { ok: true, message: markSentAnyway ? "Invoice marked as sent" : "Invoice sent", invoiceId };
}

/**
 * Resend the invoice email to the stored client address. Invoice must be SENT.
 * No status change; bumps emailCount and lastEmailedAt.
 */
export async function resendInvoiceEmailAction(
  orgSlug: string,
  invoiceId: string,
  prevState: StatusActionState | null | undefined,
  formData: FormData
): Promise<StatusActionState> {
  const guard = await requireOrgAction(orgSlug, "invoice:send");
  if (!guard.ok) {
    return { ok: false, error: guard.error, message: ERROR_MESSAGE[guard.error] };
  }
  const orgId = guard.ctx.org.id;
  const userId = guard.ctx.userId;
  void prevState;
  void formData;

  const invoice = await loadInvoiceForSend(orgId, invoiceId);
  if (!invoice) {
    return { ok: false, error: "NOT_FOUND", message: ERROR_MESSAGE.NOT_FOUND };
  }
  if (invoice.status !== "SENT") {
    return { ok: false, error: "NOT_SENDABLE", message: "Only sent invoices can be re-emailed." };
  }
  if (!invoice.client || !isValidEmail(invoice.client.email)) {
    return { ok: false, error: "NOT_SENDABLE", message: "Client email is required to resend by email." };
  }
  if (invoice.lastEmailedAt && Date.now() - invoice.lastEmailedAt.getTime() < RATE_LIMIT_WINDOW_MS) {
    return { ok: false, error: "RATE_LIMITED", message: ERROR_MESSAGE.RATE_LIMITED };
  }
  if (invoice.emailCount >= MAX_EMAIL_COUNT) {
    return { ok: false, error: "RATE_LIMITED", message: "This invoice has reached its email limit." };
  }

  const replyTo = await senderEmail();
  const clientEmail = invoice.client!.email;
  const totals = calcTotals(invoice.items, invoice.vatBps);
  const isDemo = isDemoOrg(guard.ctx.org);
  let emailResult: { ok: boolean; error?: string } | null = null;
  if (!isDemo) {
    emailResult = await sendInvoiceEmail(invoiceEmailInput(guard.ctx.org.name, replyTo, invoice, totals, null));
  }

  if (emailResult && !emailResult.ok) {
    await tenantDb(orgId).invoiceEvent.create({
      data: {
        orgId,
        invoiceId,
        type: "EMAIL_FAILED",
        actorUserId: userId,
        meta: { to: maskEmail(invoice.client.email), reason: emailResult.error },
      },
    });
    return { ok: false, error: "EMAIL_FAILED", message: `The email could not be sent: ${emailResult.error}` };
  }

  try {
    await db.$transaction(async (tx) => {
      await tx.invoice.updateMany({
        where: { id: invoiceId, status: "SENT", orgId },
        data: { lastEmailedAt: new Date(), emailCount: { increment: 1 } },
      });
      await tenantDb(orgId, tx).invoiceEvent.create({
        data: {
          orgId,
          invoiceId,
          type: "EMAIL_SENT",
          actorUserId: userId,
          meta: { to: clientEmail },
        },
      });
    });
  } catch {
    return { ok: false, error: "STALE_STATUS", message: ERROR_MESSAGE.STALE_STATUS };
  }

  revalidatePath(`/dashboard/${orgSlug}/invoices`);
  revalidatePath(`/dashboard/${orgSlug}/invoices/${invoiceId}`);
  return {
    ok: true,
    message: isDemo ? "Demo mode: no real email is sent" : "Invoice re-emailed",
    invoiceId,
  };
}

/**
 * Mark a SENT invoice as PAID with a payment date and optional note.
 */
export async function markPaidAction(
  orgSlug: string,
  invoiceId: string,
  prevState: StatusActionState | null | undefined,
  formData: FormData
): Promise<StatusActionState> {
  const guard = await requireOrgAction(orgSlug, "invoice:mark-paid");
  if (!guard.ok) {
    return { ok: false, error: guard.error, message: ERROR_MESSAGE[guard.error] };
  }
  const orgId = guard.ctx.org.id;
  const userId = guard.ctx.userId;

  const invoice = await loadInvoiceForSend(orgId, invoiceId);
  if (!invoice) {
    return { ok: false, error: "NOT_FOUND", message: ERROR_MESSAGE.NOT_FOUND };
  }
  if (invoice.status !== "SENT") {
    if (invoice.status === "DRAFT") {
      return { ok: false, error: "NOT_SENDABLE", message: "Send the invoice first" };
    }
    return { ok: false, error: "NOT_SENDABLE", message: "Only sent invoices can be marked as paid." };
  }

  const parsed = validateMarkPaidFormData(formData, invoice.issueDate);
  if (!parsed.ok) {
    return { fieldErrors: parsed.fieldErrors };
  }
  const { paidDate, paymentNote } = parsed.data;

  let result;
  try {
    result = await db.$transaction(async (tx) => {
      return await markInvoicePaid(tx, {
        orgId,
        invoiceId,
        paidAt: paidDate,
        paymentNote,
        actorUserId: userId,
        source: "manual",
        now: paidDate,
      });
    });
  } catch {
    return { ok: false, error: "STALE_STATUS", message: ERROR_MESSAGE.STALE_STATUS };
  }

  if ((result as { ok: boolean; alreadyPaid?: boolean }).alreadyPaid) {
    revalidatePath(`/dashboard/${orgSlug}/invoices`);
    revalidatePath(`/dashboard/${orgSlug}/invoices/${invoiceId}`);
    return { ok: true, alreadyPaid: true, message: "Invoice is already marked as paid", invoiceId };
  }
  if (!(result as { ok: boolean }).ok) {
    return { ok: false, error: "STALE_STATUS", message: ERROR_MESSAGE.STALE_STATUS };
  }

  revalidatePath(`/dashboard/${orgSlug}/invoices`);
  revalidatePath(`/dashboard/${orgSlug}/invoices/${invoiceId}`);
  return { ok: true, message: "Invoice marked as paid", invoiceId };
}

/**
 * Revert a PAID invoice back to SENT. OWNER only (enforced by permission).
 */
export async function revertPaidAction(
  orgSlug: string,
  invoiceId: string
): Promise<{
  ok: boolean;
  error?: "UNAUTHENTICATED" | "NOT_FOUND" | "FORBIDDEN" | "STALE_STATUS";
  message?: string;
  invoiceId?: string;
}> {
  const guard = await requireOrgAction(orgSlug, "invoice:revert");
  if (!guard.ok) {
    return { ok: false, error: guard.error, message: ERROR_MESSAGE[guard.error] };
  }
  const orgId = guard.ctx.org.id;

  const invoice = await loadInvoiceForSend(orgId, invoiceId);
  if (!invoice) {
    return { ok: false, error: "NOT_FOUND", message: ERROR_MESSAGE.NOT_FOUND };
  }
  if (invoice.status !== "PAID") {
    return { ok: false, error: "STALE_STATUS", message: "Only paid invoices can be reverted." };
  }

  let result;
  try {
    result = await db.$transaction(async (tx) => {
      return await revertToSent(tx, guard.ctx, invoiceId, new Date());
    });
  } catch {
    return { ok: false, error: "STALE_STATUS", message: ERROR_MESSAGE.STALE_STATUS };
  }
  if (!(result as { ok: boolean }).ok) {
    return { ok: false, error: "STALE_STATUS", message: ERROR_MESSAGE.STALE_STATUS };
  }

  revalidatePath(`/dashboard/${orgSlug}/invoices`);
  revalidatePath(`/dashboard/${orgSlug}/invoices/${invoiceId}`);
  return { ok: true, message: "Invoice reverted to sent", invoiceId };
}
