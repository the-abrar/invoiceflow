"use client";

import { useActionState } from "react";
import { acceptInviteFormAction } from "./actions";

interface AcceptFormProps {
  orgName: string;
  role: string;
  token: string;
}

export function AcceptForm({ orgName, role, token }: AcceptFormProps) {
  const [state, formAction, isPending] = useActionState(acceptInviteFormAction, null);

  return (
    <div className="min-h-screen bg-background flex items-center justify-center p-4">
      <div className="bg-card p-8 rounded-2xl shadow-sm border border-border max-w-md w-full">
        <h2 className="font-display text-lg font-bold tracking-tight text-charcoal mb-2">Accept invitation</h2>
        <p className="text-foreground/50 text-sm mb-6">
          You&rsquo;ve been invited to join <strong>{orgName}</strong> on InvoiceFlow as a <strong>{role}</strong>.
        </p>

        {state && !state.ok && (
          <div className="mb-4 p-3 bg-red-50 border border-red-200 text-red-700 text-sm rounded-xl">
            {state.message}
          </div>
        )}

        <form action={formAction}>
          <input type="hidden" name="token" value={token} />
          <button
            type="submit"
            disabled={isPending}
            className="w-full px-4 py-2 bg-charcoal text-white rounded-xl font-medium hover:bg-gray-800 disabled:bg-gray-400 disabled:cursor-not-allowed transition-transform duration-100 active:scale-[0.98]"
          >
            {isPending ? "Accepting..." : "Accept invitation"}
          </button>
        </form>
      </div>
    </div>
  );
}
