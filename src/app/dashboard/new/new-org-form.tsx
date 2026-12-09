"use client";

import { useActionState } from "react";
import { createOrgAction } from "@/app/dashboard/actions";
import { FormField } from "@/components/FormField";
import { Button } from "@/components/ui/Button";

import Link from "next/link";

export function NewOrgForm() {
  const [state, formAction, isPending] = useActionState(createOrgAction, {
    fieldErrors: undefined,
    message: undefined,
  });

  return (
    <div className="rounded-xl border border-[#E5E7EB] bg-white shadow-[0_1px_2px_rgba(0,0,0,0.03)] p-8">
      {state.message && (
        <div className="mb-4 p-3 rounded-xl bg-[#D97706]/10 border border-[#D97706]/30 text-[#9A3412] text-sm">
          {state.message}
        </div>
      )}

      <form action={formAction} className="space-y-4">
        <FormField
          id="name"
          label="Organization name"
          type="text"
          autoComplete="organization"
          placeholder="Acme Ltd"
          error={state.fieldErrors?.name}
          required
        />

        <Button variant="accent" loading={isPending} type="submit">
          Create organization
        </Button>
      </form>

        <p className="mt-6 text-center text-sm text-[#6B7280]">
          Already have an organization?{" "}
          <Link href="/dashboard" className="text-[#16A34A] hover:text-[#7A965A] font-medium">
            Go to dashboard
          </Link>
        </p>
    </div>
  );
}
