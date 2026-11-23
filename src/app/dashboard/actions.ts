"use server";

import { getSessionUser } from "@/lib/session";
import { db } from "@/lib/db";
import { createOrgSchema, type CreateOrgInput } from "@/lib/validators";
import { generateUniqueSlug } from "@/lib/slug";
import { resolveOrgAccess } from "@/lib/tenant";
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

export type ActionState = {
  fieldErrors?: Record<string, string[]>;
  message?: string;
}

function isPrismaErrorCode(error: unknown, code: string): boolean {
  return (
    error != null &&
    typeof error === "object" &&
    "code" in error &&
    (error as Record<string, unknown>).code === code
  );
}

/**
 * Creates an organization + OWNER membership in a single transaction.
 *
 * Security: the user id comes from `getSessionUser()` (the session + DB user
 * row), never from form data. If the session is stale (JWT valid but the User
 * row was deleted) we return a friendly error instead of letting Prisma throw
 * a P2003 foreign-key error. A P2003 inside the transaction is also caught and
 * reported the same way; the transaction rolls back so nothing is created.
 */
export async function createOrgAction(
  prevState: ActionState | undefined,
  formData: FormData
): Promise<ActionState> {
  const sessionState = await getSessionUser();
  if (sessionState.kind !== "authenticated") {
    return { message: "Your session expired, please log in again." };
  }

  const raw = { name: formData.get("name") as string };
  const parsed = createOrgSchema.safeParse(raw);
  if (!parsed.success) {
    const fieldErrors: Record<string, string[]> = {};
    for (const issue of parsed.error.issues) {
      const path = issue.path[0] as string;
      if (!fieldErrors[path]) fieldErrors[path] = [];
      fieldErrors[path].push(issue.message);
    }
    return { fieldErrors };
  }

  const { name }: CreateOrgInput = parsed.data;

  let slug: string | null = null;
  let lastError: Error | null = null;

  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      const candidate = await generateUniqueSlug(name, async (s) => {
        const count = await db.organization.count({ where: { slug: s } });
        return count > 0;
      });

      const org = await db.$transaction(async (tx) => {
        const created = await tx.organization.create({
          data: { name, slug: candidate, defaultCurrency: "GBP", plan: "FREE" },
        });
        await tx.membership.create({
          data: { userId: sessionState.user.id, orgId: created.id, role: "OWNER" },
        });
        return created;
      });

      slug = org.slug;
      break;
    } catch (error) {
      if (isPrismaErrorCode(error, "P2003")) {
        return { message: "Your session expired, please log in again." };
      }
      lastError = error as Error;
    }
  }

  if (!slug) {
    throw lastError ?? new Error("Failed to create organization");
  }

  await setLastOrgCookie(slug);
  revalidatePath("/dashboard", "layout");
  redirect(`/dashboard/${slug}`);
}

export async function switchOrgAction(slug: string): Promise<void> {
  const sessionState = await getSessionUser();
  if (sessionState.kind !== "authenticated") {
    return; // not logged in or stale session: do nothing
  }

  const access = await resolveOrgAccess(sessionState.user.id, slug, "MEMBER");
  if (!access.ok) {
    return; // not a member, do nothing
  }

  await setLastOrgCookie(slug);
  redirect(`/dashboard/${slug}`);
}

export async function switchOrgFormAction(formData: FormData): Promise<void> {
  const slug = formData.get("slug") as string;
  await switchOrgAction(slug);
}
