"use client";

import { useActionState } from "react";
import { createInviteAction, type InviteActionState } from "./actions";
import { Button } from "@/components/ui/Button";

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
    <div className="rounded-xl border border-[#E5E7EB] bg-white shadow-[0_1px_2px_rgba(0,0,0,0.03)] p-4">
      <form action={formAction} className="space-y-3">
        <input type="hidden" name="orgSlug" value={orgSlug} />

        <div className="grid grid-cols-2 gap-3">
          <label htmlFor="email" className="text-sm font-medium text-[#111111]">Email</label>
          <label htmlFor="role" className="text-sm font-medium text-[#111111]">Role</label>
          <input
            id="email"
            name="email"
            type="email"
            autoComplete="email"
            placeholder="you@example.com"
            required
            className="w-full min-h-[42px] rounded-xl bg-white border-[#E5E7EB] px-3.5 py-2.5 text-sm text-[#111111] placeholder:text-[#9CA3AF] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#22C55E]/50 focus:border-[#22C55E] transition-all"
          />
          <select
            id="role"
            name="role"
            className="w-full min-h-[42px] rounded-xl bg-white border-[#E5E7EB] px-3.5 py-2.5 text-sm text-[#111111] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#22C55E]/50 focus:border-[#22C55E] transition-all"
          >
            <option value="MEMBER">Member</option>
            <option value="OWNER">Owner</option>
          </select>
        </div>

        {state?.fieldErrors?.email && (
          <p className="text-sm text-[#D97706]">{state.fieldErrors.email.join(" ")}</p>
        )}
        {state?.fieldErrors?.role && (
          <p className="text-sm text-[#D97706]">{state.fieldErrors.role.join(" ")}</p>
        )}

        <Button variant="accent" disabled={isPending} type="submit">
          {isPending ? "Sending…" : "Invite"}
        </Button>

        {state?.error && (
          <p className="mt-3 text-sm text-[#D97706]">{state.error}</p>
        )}
        {state?.message && !state?.ok && (
          <p className="mt-3 text-sm text-[#D97706]">{state.message}</p>
        )}

        {state?.ok && state?.email && state?.link && (
        <div className="mt-4 rounded-xl bg-[#DCFCE7] border border-[#86EFAC] p-3">
          <p className="text-sm text-[#166534] mb-2">
              {state.emailSent
                ? "Invitation sent to " + state.email
                : "Email could not be sent, share this link manually"}
            </p>
            <div className="flex gap-2">
              <input
                type="text"
                value={state.link}
                readOnly
                className="flex-1 min-h-[42px] rounded-xl bg-white border-[#E5E7EB] px-3.5 py-2.5 text-sm text-[#111111] break-all"
              />
              <Button variant="glass" onClick={(e) => {
                e.preventDefault();
                navigator.clipboard.writeText(state.link!);
              }}>
                Copy
              </Button>
            </div>
          </div>
        )}
      </form>
    </div>
  );
}
