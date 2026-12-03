"use client";

import { useActionState } from "react";
import { createInviteAction, type InviteActionState } from "./actions";

interface InviteFormProps {
  orgSlug: string;
}

export function InviteForm({ orgSlug }: InviteFormProps) {
  const [state, formAction, isPending] = useActionState(
    async (prevState: InviteActionState | undefined, formData: FormData) => {
      return createInviteAction(orgSlug, prevState, formData);
    },
    {
      message: undefined,
      fieldErrors: undefined,
    }
  );

  return (
    <div className="bg-gray-50 p-4 rounded-lg border border-gray-200">
      <form action={formAction} className="space-y-3">
        <input type="hidden" name="orgSlug" value={orgSlug} />

        <div className="grid grid-cols-2 gap-3">
          <label htmlFor="email" className="text-sm font-medium text-gray-700">Email</label>
          <label htmlFor="role" className="text-sm font-medium text-gray-700">Role</label>
          <input
            id="email"
            name="email"
            type="email"
            autoComplete="email"
            placeholder="you@example.com"
            required
            className="w-full px-3 py-2 border rounded-md border-gray-300 focus:ring-blue-500 focus:outline-none"
          />
          <select
            id="role"
            name="role"
            className="w-full px-3 py-2 border rounded-md border-gray-300 focus:ring-blue-500 focus:outline-none"
          >
            <option value="MEMBER">Member</option>
            <option value="OWNER">Owner</option>
          </select>
        </div>

        {state?.fieldErrors?.email && (
          <p className="text-sm text-red-600">{state.fieldErrors.email.join(" ")}</p>
        )}
        {state?.fieldErrors?.role && (
          <p className="text-sm text-red-600">{state.fieldErrors.role.join(" ")}</p>
        )}

        <button
          type="submit"
          disabled={isPending}
          className="w-full px-4 py-2 bg-blue-600 text-white rounded-md font-medium hover:bg-blue-700 disabled:bg-gray-300 transition-colors"
        >
          {isPending ? "Sending..." : "Invite"}
        </button>

        {state?.error && (
          <p className="mt-3 text-sm text-red-600">{state.error}</p>
        )}
        {state?.message && !state?.ok && (
          <p className="mt-3 text-sm text-red-600">{state.message}</p>
        )}

        {state?.ok && state?.email && state?.link && (
          <div className="mt-4 p-3 bg-green-50 border border-green-200 rounded">
            <p className="text-sm text-green-800 mb-2">
              {state.emailSent
                ? "Invitation sent to " + state.email
                : "Email could not be sent, share this link manually"}
            </p>
            <div className="flex gap-2">
              <input
                type="text"
                value={state.link}
                readOnly
                className="flex-1 px-3 py-2 border border-gray-300 rounded-md text-sm text-blue-600 break-all"
              />
              <button
                onClick={(e) => {
                  e.preventDefault();
                  navigator.clipboard.writeText(state.link!);
                }}
                className="px-4 py-2 bg-blue-600 text-white rounded-md text-sm font-medium hover:bg-blue-700"
              >
                Copy
              </button>
            </div>
          </div>
        )}
      </form>
    </div>
  );
}
