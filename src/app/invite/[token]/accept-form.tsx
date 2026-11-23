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
    <div className="min-h-screen bg-gray-50 flex items-center justify-center p-4">
      <div className="bg-white p-8 rounded-lg shadow-sm border border-gray-100 max-w-md w-full">
        <h2 className="text-lg font-bold text-gray-800 mb-2">Accept invitation</h2>
        <p className="text-gray-500 text-sm mb-6">
          You&rsquo;ve been invited to join <strong>{orgName}</strong> on InvoiceFlow as a <strong>{role}</strong>.
        </p>

        {state && !state.ok && (
          <div className="mb-4 p-3 bg-red-50 border border-red-200 text-red-700 text-sm rounded">
            {state.message}
          </div>
        )}

        <form action={formAction}>
          <input type="hidden" name="token" value={token} />
          <button
            type="submit"
            disabled={isPending}
            className="w-full px-4 py-2 bg-blue-600 text-white rounded-md font-medium hover:bg-blue-700 disabled:bg-gray-300 transition-colors"
          >
            {isPending ? "Accepting..." : "Accept invitation"}
          </button>
        </form>
      </div>
    </div>
  );
}
