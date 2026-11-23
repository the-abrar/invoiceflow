"use server";

import { getSessionUser } from "@/lib/session";
import { db } from "@/lib/db";
import { hashInviteToken } from "@/lib/invite-token";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";

const COOKIE_NAME = "last_org";
const COOKIE_MAX_AGE = 30 * 24 * 60 * 60; // 30 days

async function setLastOrgCookie(slug: string): Promise<void> {
  const cookieStore = await cookies();
  cookieStore.set(COOKIE_NAME, slug, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: COOKIE_MAX_AGE,
  });
}

export type AcceptInviteResult =
  | { ok: true; orgSlug: string }
  | { ok: false; error: "INVALID" | "EXPIRED" | "USED" | "EMAIL_MISMATCH" | "SESSION_EXPIRED"; message: string };

/**
 * Accepts an invitation. Runs the acceptance in a single Prisma transaction
 * for race safety:
 *
 * 1. Conditionally mark the invitation as accepted (only if acceptedAt is
 *    null and expiresAt is in the future). If 0 rows updated, the invite is
 *    no longer valid.
 * 2. Create the Membership. If a Membership already exists (P2002), treat
 *    as success without changing the existing role.
 *
 * Two simultaneous accepts produce exactly one acceptance and one membership.
 * Raw `db` is used to look up the invitation by token (acceptance is
 * cross-tenant by nature); all org-scoped writes go through the transaction.
 */
export async function acceptInviteAction(
  token: string
): Promise<AcceptInviteResult> {
  const sessionState = await getSessionUser();
  if (sessionState.kind !== "authenticated") {
    return {
      ok: false,
      error: "SESSION_EXPIRED",
      message: "Your session has expired. Please sign in again.",
    };
  }

  const userEmail = sessionState.user.email.toLowerCase();
  const tokenHash = hashInviteToken(token);
  const now = new Date();

  // Look up the invitation by token hash (raw db: acceptance is cross-tenant).
  const invitation = await db.invitation.findUnique({
    where: { token: tokenHash },
    select: {
      id: true,
      email: true,
      role: true,
      expiresAt: true,
      acceptedAt: true,
      orgId: true,
      org: { select: { id: true, name: true, slug: true } },
    },
  });

  if (!invitation) {
    return {
      ok: false,
      error: "INVALID",
      message: "This invitation link is invalid or has already been used.",
    };
  }

  if (invitation.acceptedAt !== null) {
    return {
      ok: false,
      error: "USED",
      message: "This invitation has already been accepted.",
    };
  }

  if (invitation.expiresAt.getTime() <= now.getTime()) {
    return {
      ok: false,
      error: "EXPIRED",
      message: "This invitation has expired.",
    };
  }

  // Email must match (lowercased on both sides).
  if (invitation.email.toLowerCase() !== userEmail) {
    return {
      ok: false,
      error: "EMAIL_MISMATCH",
      message: "This invitation was sent to a different email address.",
    };
  }

  let orgSlug = "";

  // Race-safe acceptance in a single transaction.
  try {
    await db.$transaction(async (tx) => {
      // Step 1: conditionally mark as accepted.
      const updated = await tx.invitation.updateMany({
        where: {
          id: invitation.id,
          acceptedAt: null,
          expiresAt: { gt: now },
        },
        data: { acceptedAt: now },
      });

      if (updated.count === 0) {
        throw new Error("invitation-no-longer-valid");
      }

      // Step 2: load the org for the redirect target.
      const org = await tx.organization.findUnique({
        where: { id: invitation.orgId },
        select: { slug: true },
      });
      if (!org) {
        throw new Error("organization-not-found");
      }
      orgSlug = org.slug;

      // Step 3: create the membership.
      try {
        await tx.membership.create({
          data: {
            userId: sessionState.user.id,
            orgId: invitation.orgId,
            role: invitation.role as "MEMBER" | "OWNER",
          },
        });
      } catch (error: unknown) {
        if (
          error != null &&
          typeof error === "object" &&
          "code" in error &&
          (error as { code: string }).code === "P2002"
        ) {
          // Membership already exists: treat as success without changing role.
          return;
        }
        throw error;
      }
    });
  } catch (error: unknown) {
    if (error instanceof Error && error.message === "invitation-no-longer-valid") {
      return { ok: false, error: "INVALID", message: "This invitation is no longer valid." };
    }
    throw error;
  }

  // Success: set cookie, revalidate, redirect. redirect() is outside the
  // try/catch so NEXT_REDIRECT is never swallowed.
  await setLastOrgCookie(orgSlug);
  revalidatePath("/dashboard", "layout");
  redirect(`/dashboard/${orgSlug}`);
}

/**
 * Form-action wrapper for acceptInviteAction. Extracts the token from
 * FormData so it can be used directly as a form action.
 */
export async function acceptInviteFormAction(
  _prevState: unknown,
  formData: FormData
): Promise<AcceptInviteResult> {
  const token = formData.get("token") as string;
  return acceptInviteAction(token);
}
