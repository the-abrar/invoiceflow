"use client";

import { useActionState } from "react";
import { registerAction } from "@/app/(auth)/actions";
import { FormField } from "@/components/FormField";
import { Button } from "@/components/ui/Button";
import Link from "next/link";

interface RegisterFormProps {
  callbackUrl: string;
}

export function RegisterForm({ callbackUrl }: RegisterFormProps) {
  const [state, formAction, isPending] = useActionState(registerAction, {
    message: undefined,
    fieldErrors: undefined,
  });

  return (
    <div className="min-h-screen flex items-center justify-center p-4">
      <div className="max-w-md w-full rounded-2xl bg-white/85 backdrop-blur-2xl border border-white/80 shadow-2xl p-8">
        <h1 className="font-display text-2xl font-bold tracking-tight text-center text-[#0F0F0F] mb-8">Create an account</h1>

        {state.message && (
          <div className="mb-4 p-3 rounded-xl bg-[#F87171]/10 border border-[#F87171]/30 text-[#9A3412] text-sm">
            {state.message}
          </div>
        )}

        <form action={formAction} className="space-y-4">
          <input type="hidden" name="callbackUrl" value={callbackUrl} />

          <FormField
            id="name"
            label="Full name"
            type="text"
            autoComplete="name"
            placeholder="Jane Doe"
            error={state.fieldErrors?.name}
            required
          />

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
            autoComplete="new-password"
            placeholder="••••••••"
            error={state.fieldErrors?.password}
            required
          />

          <FormField
            id="confirmPassword"
            label="Confirm password"
            type="password"
            autoComplete="new-password"
            placeholder="••••••••"
            error={state.fieldErrors?.confirmPassword}
            required
          />

          <Button variant="primary" loading={isPending} type="submit">
            Create account
          </Button>
        </form>

        <p className="mt-6 text-center text-sm text-[#52525B]">
          Already have an account?{" "}
          <Link
            href={`/login?callbackUrl=${encodeURIComponent(callbackUrl)}`}
            className="text-[#8BA66B] hover:text-[#7A965A] font-medium"
          >
            Sign in
          </Link>
        </p>
      </div>
    </div>
  );
}
