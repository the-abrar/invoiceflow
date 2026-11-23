"use server";

import { auth } from "@/lib/auth";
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

type ActionState = {
  fieldErrors?: Record<string, string[]>;
  message?: string;
}

export async function createOrgAction(
  prevState: ActionState | undefined,
  formData: FormData
): Promise<ActionState> {
  const session = await auth();
  if (!session?.user) {
    redirect("/login");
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
          data: { userId: session.user.id, orgId: created.id, role: "OWNER" },
        });
        return created;
      });

      slug = org.slug;
      break;
    } catch (error) {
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
  const session = await auth();
  if (!session?.user) {
    return;
  }

  const access = await resolveOrgAccess(session.user.id, slug, "MEMBER");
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
