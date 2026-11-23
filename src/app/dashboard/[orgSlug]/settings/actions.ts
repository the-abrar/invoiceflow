"use server";

import { requireOrgAction } from "@/lib/tenant";
import { db } from "@/lib/db";
import { createOrgSchema } from "@/lib/validators/org";
import { revalidatePath } from "next/cache";

export type ActionState = {
  fieldErrors?: Record<string, string[]>;
  message?: string;
  error?: "UNAUTHENTICATED" | "NOT_FOUND" | "FORBIDDEN";
}

const ERROR_MESSAGE: Record<string, string> = {
  UNAUTHENTICATED: "Please sign in to rename the organization.",
  NOT_FOUND: "Organization not found.",
  FORBIDDEN: "Only owners can rename the organization.",
};

/**
 * Renames an organization. Owner-only (org:update).
 *
 * Security: the org id comes from `requireOrgAction` (the guard result),
 * never from form data. A forged hidden `orgId` field in formData is ignored.
 * The slug is never changed.
 */
export async function updateOrgNameAction(
  orgSlug: string,
  prevState: ActionState | undefined,
  formData: FormData
): Promise<ActionState> {
  const guard = await requireOrgAction(orgSlug, "org:update");
  if (!guard.ok) {
    return { error: guard.error, message: ERROR_MESSAGE[guard.error] };
  }

  const raw = { name: formData.get("org-name") as string };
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

  await db.organization.update({
    where: { id: guard.ctx.org.id },
    data: { name: parsed.data.name },
  });

  revalidatePath(`/dashboard/${orgSlug}`);
  return { message: "Organization name updated" };
}
