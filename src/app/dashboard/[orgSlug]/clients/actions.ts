"use server";

// src/app/dashboard/[orgSlug]/clients/actions.ts
// Guarded server actions for clients. Every action scopes data through
// tenantDb(ctx.org.id); the org id never comes from form data.

import { requireOrgAction } from "@/lib/tenant";
import { tenantDb } from "@/lib/tenant-db";
import { clientSchema, type ClientInput } from "@/lib/validators/client";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { isDemoOrg } from "@/lib/demo-safety";

export type ClientActionState = {
  fieldErrors?: Record<string, string[]>;
  message?: string;
  error?: "UNAUTHENTICATED" | "NOT_FOUND" | "FORBIDDEN" | "HAS_INVOICES";
  ok?: boolean;
  duplicateEmail?: boolean;
  clientId?: string;
  invoiceCount?: number;
};

const ERROR_MESSAGE: Record<string, string> = {
  UNAUTHENTICATED: "Please sign in to manage clients.",
  NOT_FOUND: "Client not found.",
  FORBIDDEN: "You don't have permission to manage clients in this organization.",
};

function isPrismaErrorCode(error: unknown, code: string): boolean {
  return (
    error != null &&
    typeof error === "object" &&
    "code" in error &&
    (error as Record<string, unknown>).code === code
  );
}

function rawClientInput(formData: FormData): ClientInput {
  return {
    name: (formData.get("name") ?? "") as string,
    email: (formData.get("email") ?? "") as string,
    phone: (formData.get("phone") ?? "") as string,
    vatNumber: (formData.get("vatNumber") ?? "") as string,
    address: (formData.get("address") ?? "") as string,
    notes: (formData.get("notes") ?? "") as string,
  };
}

function fieldErrorsFromZod(issues: { message: string; path: unknown[] }[]): Record<string, string[]> {
  const fieldErrors: Record<string, string[]> = {};
  for (const problem of issues) {
    const path = String(problem.path[0] ?? "form");
    if (!fieldErrors[path]) fieldErrors[path] = [];
    fieldErrors[path].push(problem.message);
  }
  return fieldErrors;
}

/**
 * Creates a client (client:write). The org id comes from requireOrgAction,
 * never from form data. A forged orgId field is ignored.
 *
 * Duplicate email within the same org is a non-blocking warning: the action
 * returns { ok: false, duplicateEmail: true } unless the form sent
 * confirmDuplicate=true, in which case the client is created anyway.
 */
export async function createClientAction(
  orgSlug: string,
  prevState: ClientActionState | null | undefined,
  formData: FormData
): Promise<ClientActionState> {
  const guard = await requireOrgAction(orgSlug, "client:write");
  if (!guard.ok) {
    return { ok: false, error: guard.error, message: ERROR_MESSAGE[guard.error] };
  }

  const orgId = guard.ctx.org.id;

  // Demo data limit: max 100 clients per demo workspace.
  if (isDemoOrg(guard.ctx.org)) {
    const clientCount = (await tenantDb(orgId).client.count()) as unknown as number;
    if (clientCount >= 100) {
      return { ok: false, message: "Demo data limit reached: this demo workspace allows up to 100 clients." };
    }
  }

  const parsed = clientSchema.safeParse(rawClientInput(formData));
  if (!parsed.success) {
    return { fieldErrors: fieldErrorsFromZod(parsed.error.issues) };
  }

  const { email, ...data } = parsed.data;
  const confirmDuplicate = formData.get("confirmDuplicate") === "true";

  const existing = await tenantDb(orgId).client.findFirst({
    where: { email },
    select: { id: true, name: true },
  });
  if (existing && !confirmDuplicate) {
    return {
      ok: false,
      duplicateEmail: true,
      message: "A client with this email already exists in this organization.",
    };
  }

  await tenantDb(orgId).client.create({
    data: {
      name: data.name,
      email,
      phone: data.phone ?? null,
      vatNumber: data.vatNumber ?? null,
      address: data.address ?? null,
      notes: data.notes ?? null,
    },
  });

  revalidatePath(`/dashboard/${orgSlug}/clients`);
  redirect(`/dashboard/${orgSlug}/clients?created=1`);
}

/**
 * Updates a client (client:write). Loads by id first via tenantDb, so a
 * missing or cross-org client id returns NOT_FOUND. Only whitelisted fields
 * are updated; id and orgId are never taken from form data.
 */
export async function updateClientAction(
  orgSlug: string,
  clientId: string,
  prevState: ClientActionState | null | undefined,
  formData: FormData
): Promise<ClientActionState> {
  const guard = await requireOrgAction(orgSlug, "client:write");
  if (!guard.ok) {
    return { ok: false, error: guard.error, message: ERROR_MESSAGE[guard.error] };
  }

  const orgId = guard.ctx.org.id;

  const existing = await tenantDb(orgId).client.findUnique({
    where: { id: clientId },
    select: { id: true },
  });
  if (!existing) {
    return { ok: false, error: "NOT_FOUND", message: ERROR_MESSAGE.NOT_FOUND };
  }

  const parsed = clientSchema.safeParse(rawClientInput(formData));
  if (!parsed.success) {
    return { fieldErrors: fieldErrorsFromZod(parsed.error.issues) };
  }

  const data = parsed.data;
  await tenantDb(orgId).client.update({
    where: { id: clientId },
    data: {
      name: data.name,
      email: data.email,
      phone: data.phone ?? null,
      vatNumber: data.vatNumber ?? null,
      address: data.address ?? null,
      notes: data.notes ?? null,
    },
  });

  revalidatePath(`/dashboard/${orgSlug}/clients`);
  revalidatePath(`/dashboard/${orgSlug}/clients/${clientId}`);
  return { ok: true, message: "Client updated" };
}

/**
 * Deletes a client (client:delete, OWNER only). A client that has invoices
 * cannot be deleted: returns { ok: false, error: "HAS_INVOICES", invoiceCount }.
 * Catches Prisma P2003 (FK) as the same friendly error for race safety.
 */
export async function deleteClientAction(
  orgSlug: string,
  clientId: string
): Promise<{ ok: boolean; error?: "UNAUTHENTICATED" | "NOT_FOUND" | "FORBIDDEN" | "HAS_INVOICES"; message?: string; invoiceCount?: number }> {
  const guard = await requireOrgAction(orgSlug, "client:delete");
  if (!guard.ok) {
    return { ok: false, error: guard.error, message: ERROR_MESSAGE[guard.error] };
  }

  const orgId = guard.ctx.org.id;

  const client = await tenantDb(orgId).client.findUnique({
    where: { id: clientId },
    select: { id: true, name: true },
  });
  if (!client) {
    return { ok: false, error: "NOT_FOUND", message: ERROR_MESSAGE.NOT_FOUND };
  }

  const invoiceCount = (await tenantDb(orgId).invoice.count({ where: { clientId } })) as number;
  if (invoiceCount > 0) {
    return {
      ok: false,
      error: "HAS_INVOICES",
      message: `This client has ${invoiceCount} invoice${invoiceCount === 1 ? "" : "s"}. Delete or reassign them first.`,
      invoiceCount,
    };
  }

  try {
    await tenantDb(orgId).client.delete({ where: { id: clientId } });
  } catch (error) {
    if (isPrismaErrorCode(error, "P2003")) {
      return {
        ok: false,
        error: "HAS_INVOICES",
        message: "This client has invoices. Delete or reassign them first.",
        invoiceCount: 0,
      };
    }
    throw error;
  }

  revalidatePath(`/dashboard/${orgSlug}/clients`);
  revalidatePath(`/dashboard/${orgSlug}/clients/${clientId}`);
  return { ok: true, message: "Client deleted" };
}
