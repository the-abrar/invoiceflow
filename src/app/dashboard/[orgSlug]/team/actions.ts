"use server";

import { requireOrgAction } from "@/lib/tenant";
import { tenantDb } from "@/lib/tenant-db";
import { getSessionUser } from "@/lib/session";
import { inviteSchema, type InviteInput } from "@/lib/validators";
import { generateInviteToken, INVITE_TTL_MS } from "@/lib/invite-token";
import { sendInviteEmail } from "@/lib/email";
import { revalidatePath } from "next/cache";
import { isDemoOrg } from "@/lib/demo-safety";

const PENDING_CAP_PER_ORG = 20;

function baseUrl(): string {
  return process.env.AUTH_URL ?? "http://localhost:3000";
}

export type InviteActionState = {
  fieldErrors?: Record<string, string[]>;
  message?: string;
  error?: "UNAUTHENTICATED" | "NOT_FOUND" | "FORBIDDEN";
  ok?: boolean;
  emailSent?: boolean;
  link?: string;
  email?: string;
  demoMode?: boolean;
}

function errorResult(error: "UNAUTHENTICATED" | "NOT_FOUND" | "FORBIDDEN", message: string): InviteActionState {
  return { ok: false, error, message };
}

const ERROR_MESSAGE: Record<string, string> = {
  UNAUTHENTICATED: "Please sign in to send invitations.",
  NOT_FOUND: "Invitation not found.",
  FORBIDDEN: "Only owners can invite teammates.",
};

/**
 * Creates (or replaces) an invitation for an email address within an org.
 * Owner-only (team:invite). The org id comes from requireOrgAction, never
 * from form data.
 */
export async function createInviteAction(
  orgSlug: string,
  prevState: InviteActionState | undefined,
  formData: FormData
): Promise<InviteActionState> {
  const guard = await requireOrgAction(orgSlug, "team:invite");
  if (!guard.ok) {
    return errorResult(guard.error, ERROR_MESSAGE[guard.error]);
  }

  const orgId = guard.ctx.org.id;
  const orgName = guard.ctx.org.name;

  const sessionState = await getSessionUser();
  const inviterEmail = sessionState.kind === "authenticated" ? sessionState.user.email : "a teammate";

  const raw = {
    email: formData.get("email") as string,
    role: formData.get("role") as string,
  };

  const parsed = inviteSchema.safeParse(raw);
  if (!parsed.success) {
    const fieldErrors: Record<string, string[]> = {};
    for (const issue of parsed.error.issues) {
      const path = issue.path[0] as string;
      if (!fieldErrors[path]) fieldErrors[path] = [];
      fieldErrors[path].push(issue.message);
    }
    return { fieldErrors };
  }

  const { email, role }: InviteInput = parsed.data;

  // Refuse to invite an email that already belongs to a member of the org.
  const existingMember = await tenantDb(orgId).membership.findFirst({
    where: { user: { email } },
    select: { id: true },
  });
  if (existingMember) {
    return {
      fieldErrors: { email: ["This email is already a member of the organization"] },
    };
  }

  // Enforce the pending cap (count pending invites for this org).
  const totalPending = (await tenantDb(orgId).invitation.count({
    where: { acceptedAt: null },
  })) as number;
  if (totalPending >= PENDING_CAP_PER_ORG) {
    return {
      ok: false,
      message: `This organization has reached the limit of ${PENDING_CAP_PER_ORG} pending invitations.`,
    };
  }

  // Replace an existing pending invite for the same email.
  await tenantDb(orgId).invitation.deleteMany({
    where: { email, acceptedAt: null },
  });

  const { raw: token, hash } = generateInviteToken();
  const expiresAt = new Date(Date.now() + INVITE_TTL_MS);

  await tenantDb(orgId).invitation.create({
    data: {
      email,
      role,
      token: hash,
      expiresAt,
      orgId,
    },
    select: { id: true },
  });

  const link = `${baseUrl()}/invite/${token}`;

  const isDemo = isDemoOrg(guard.ctx.org);

  // Send the email. If it fails, keep the invite and return the link so the
  // owner can copy and share it manually. Demo orgs never call the provider.
  let emailSent = false;
  if (!isDemo) {
    try {
      const result = await sendInviteEmail({
        to: email,
        orgName,
        inviterName: inviterEmail,
        role,
        link,
      });
      emailSent = result.ok;
    } catch {
      // sendInviteEmail never throws, but stay defensive.
      emailSent = false;
    }
  }

  revalidatePath(`/dashboard/${orgSlug}/team`);

  return {
    ok: true,
    emailSent,
    link,
    email,
    demoMode: isDemo,
  };
}

/**
 * Revokes (deletes) a pending invitation. Scoped by org via tenantDb, so an
 * id from another org affects nothing (returns NOT_FOUND).
 */
export async function revokeInviteAction(
  orgSlug: string,
  invitationId: string
): Promise<{ ok: boolean; error?: "UNAUTHENTICATED" | "NOT_FOUND" | "FORBIDDEN"; message?: string }> {
  const guard = await requireOrgAction(orgSlug, "team:invite");
  if (!guard.ok) {
    return { ok: false, error: guard.error, message: ERROR_MESSAGE[guard.error] };
  }

  const deleted = await tenantDb(guard.ctx.org.id).invitation.delete({
    where: { id: invitationId },
  }).catch(() => null);

  if (!deleted) {
    return { ok: false, error: "NOT_FOUND", message: ERROR_MESSAGE.NOT_FOUND };
  }

  revalidatePath(`/dashboard/${orgSlug}/team`);
  return { ok: true };
}

/**
 * Resends an invitation: deletes the old pending invite for that email and
 * creates a fresh one (new token, new expiry), then sends again. Returns the
 * new one-time link.
 */
export async function resendInviteAction(
  orgSlug: string,
  invitationId: string
): Promise<InviteActionState> {
  const guard = await requireOrgAction(orgSlug, "team:invite");
  if (!guard.ok) {
    return errorResult(guard.error, ERROR_MESSAGE[guard.error]);
  }

  const orgId = guard.ctx.org.id;
  const orgName = guard.ctx.org.name;

  const sessionState = await getSessionUser();
  const inviterEmail = sessionState.kind === "authenticated" ? sessionState.user.email : "a teammate";

  // Look up the existing invitation (scoped to this org).
  const existing = (await tenantDb(orgId).invitation.findUnique({
    where: { id: invitationId },
    select: { id: true, email: true, role: true, acceptedAt: true, expiresAt: true },
  })) as { id: string; email: string; role: string; acceptedAt: Date | null; expiresAt: Date } | null;

  if (!existing || existing.acceptedAt !== null) {
    return { ok: false, error: "NOT_FOUND", message: ERROR_MESSAGE.NOT_FOUND };
  }

  // Delete the old pending invite.
  await tenantDb(orgId).invitation.delete({
    where: { id: invitationId },
  });

  const { raw: token, hash } = generateInviteToken();
  const expiresAt = new Date(Date.now() + INVITE_TTL_MS);

  await tenantDb(orgId).invitation.create({
    data: {
      email: existing.email,
      role: existing.role,
      token: hash,
      expiresAt,
      orgId,
    },
  });

  const link = `${baseUrl()}/invite/${token}`;

  const isDemo = isDemoOrg(guard.ctx.org);

  let emailSent = false;
  if (!isDemo) {
    try {
      const result = await sendInviteEmail({
        to: existing.email,
        orgName,
        inviterName: inviterEmail,
        role: existing.role,
        link,
      });
      emailSent = result.ok;
    } catch {
      emailSent = false;
    }
  }

  revalidatePath(`/dashboard/${orgSlug}/team`);

  return {
    ok: true,
    emailSent,
    link,
    email: existing.email,
    demoMode: isDemo,
  };
}

/**
 * Form-action wrapper for revokeInviteAction. Accepts FormData so it can be
 * used directly as a form action.
 */
export async function revokeInviteFormAction(
  _prevState: unknown,
  formData: FormData
): Promise<{ ok: boolean; error?: "UNAUTHENTICATED" | "NOT_FOUND" | "FORBIDDEN"; message?: string }> {
  const orgSlug = formData.get("orgSlug") as string;
  const invitationId = formData.get("invitationId") as string;
  return revokeInviteAction(orgSlug, invitationId);
}

/**
 * Form-action wrapper for resendInviteAction. Accepts FormData so it can be
 * used directly as a form action.
 */
export async function resendInviteFormAction(
  _prevState: unknown,
  formData: FormData
): Promise<InviteActionState> {
  const orgSlug = formData.get("orgSlug") as string;
  const invitationId = formData.get("invitationId") as string;
  return resendInviteAction(orgSlug, invitationId);
}
