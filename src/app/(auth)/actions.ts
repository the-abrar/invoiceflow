"use server";

import { signIn, signOut } from "@/lib/auth";
import { AuthError } from "next-auth";
import { db } from "@/lib/db";
import { registerSchema, loginSchema, type RegisterInput, type LoginInput } from "@/lib/validators";
import bcrypt from "bcryptjs";

type ActionState = {
  fieldErrors?: Record<string, string[]>;
  message?: string;
  success?: boolean;
}

function isSafeCallbackUrl(url: string | null): boolean {
  if (!url) return true;
  return url.startsWith("/") && !url.startsWith("//");
}

export async function registerAction(prevState: ActionState | undefined, formData: FormData): Promise<ActionState> {
  const raw = {
    name: formData.get("name") as string,
    email: formData.get("email") as string,
    password: formData.get("password") as string,
    confirmPassword: formData.get("confirmPassword") as string,
  };

  const parsed = registerSchema.safeParse(raw);
  if (!parsed.success) {
    const fieldErrors: Record<string, string[]> = {};
    for (const issue of parsed.error.issues) {
      const path = issue.path[0] as string;
      if (!fieldErrors[path]) fieldErrors[path] = [];
      fieldErrors[path].push(issue.message);
    }
    return { fieldErrors };
  }

  const { name, email, password }: RegisterInput = parsed.data;
  const callbackUrl = formData.get("callbackUrl") as string | null;

  if (!isSafeCallbackUrl(callbackUrl)) {
    return { message: "Invalid callback URL" };
  }

  const existing = await db.user.findUnique({ where: { email }, select: { id: true } });
  if (existing) {
    return { fieldErrors: { email: ["An account with this email already exists"] } };
  }

  const passwordHash = await bcrypt.hash(password, 12);

  try {
    await db.user.create({
      data: { name, email, passwordHash },
    });
  } catch (error: unknown) {
    if (error && typeof error === "object" && "code" in error && (error as { code: string }).code === "P2002") {
      return { fieldErrors: { email: ["An account with this email already exists"] } };
    }
    throw error;
  }

  await signIn("credentials", { email, password, redirectTo: callbackUrl || "/dashboard" });
  return { success: true };
}

export async function loginAction(prevState: ActionState | undefined, formData: FormData): Promise<ActionState> {
  const raw = {
    email: formData.get("email") as string,
    password: formData.get("password") as string,
  };

  const parsed = loginSchema.safeParse(raw);
  if (!parsed.success) {
    const fieldErrors: Record<string, string[]> = {};
    for (const issue of parsed.error.issues) {
      const path = issue.path[0] as string;
      if (!fieldErrors[path]) fieldErrors[path] = [];
      fieldErrors[path].push(issue.message);
    }
    return { fieldErrors };
  }

  const { email, password }: LoginInput = parsed.data;
  const callbackUrl = formData.get("callbackUrl") as string | null;

  if (!isSafeCallbackUrl(callbackUrl)) {
    return { message: "Invalid callback URL" };
  }

  try {
    await signIn("credentials", { email, password, redirectTo: callbackUrl || "/dashboard" });
  } catch (error) {
    if (error instanceof AuthError) {
      return { message: "Invalid email or password" };
    }
    throw error;
  }
  return { success: true };
}

export async function logoutAction(): Promise<void> {
  await signOut({ redirectTo: "/login" });
}
