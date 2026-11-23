"use client";

import { useActionState } from "react";
import { loginAction } from "@/app/(auth)/actions";
import { FormField } from "@/components/FormField";
import { SubmitButton } from "@/components/SubmitButton";
import Link from "next/link";

interface LoginFormProps {
  sessionExpired: boolean;
  callbackUrl?: string;
}

export function LoginForm({ sessionExpired, callbackUrl }: LoginFormProps) {
  const [state, formAction, isPending] = useActionState(loginAction, {
    message: undefined,
    fieldErrors: undefined,
  });

  const resolvedCallbackUrl = callbackUrl || "/dashboard";

  return (
    <div className="min-h-screen flex items-center justify-center p-4 bg-gray-50">
      <div className="max-w-md w-full bg-white p-8 rounded-lg shadow-md">
        <h1 className="text-2xl font-bold text-center text-gray-800 mb-8">Sign in</h1>

        {sessionExpired && (
          <div className="mb-4 p-3 bg-amber-50 border border-amber-200 text-amber-800 text-sm rounded">
            Your session expired (your account was removed). Please sign in again or
            create a new account.
          </div>
        )}

        {state.message && (
          <div className="mb-4 p-3 bg-red-50 border border-red-200 text-red-700 text-sm rounded">
            {state.message}
          </div>
        )}

        <form action={formAction} className="space-y-4">
          <input type="hidden" name="callbackUrl" value={resolvedCallbackUrl} />

          <FormField
            id="email"
            label="Email"
            type="email"
            autoComplete="email"
            placeholder="you@example.com"
            error={state.fieldErrors?.email}
            required
          />

          <FormField
            id="password"
            label="Password"
            type="password"
            autoComplete="current-password"
            placeholder="••••••••"
            error={state.fieldErrors?.password}
            required
          />

          <SubmitButton loading={isPending}>Sign in</SubmitButton>
        </form>

        <p className="mt-6 text-center text-sm text-gray-600">
          No account yet?{" "}
          <Link
            href={`/register?callbackUrl=${encodeURIComponent(resolvedCallbackUrl)}`}
            className="text-blue-600 hover:text-blue-500 font-medium"
          >
            Create an account
          </Link>
        </p>
      </div>
    </div>
  );
}
