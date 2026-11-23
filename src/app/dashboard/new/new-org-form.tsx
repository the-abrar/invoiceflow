"use client";

import { useActionState } from "react";
import { createOrgAction } from "@/app/dashboard/actions";
import { FormField } from "@/components/FormField";
import { SubmitButton } from "@/components/SubmitButton";

import Link from "next/link";

export function NewOrgForm() {
  const [state, formAction, isPending] = useActionState(createOrgAction, {
    fieldErrors: undefined,
    message: undefined,
  });

  return (
    <div className="bg-white p-8 rounded-lg shadow-md">
      {state.message && (
        <div className="mb-4 p-3 bg-red-50 border border-red-200 text-red-700 text-sm rounded">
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

        <SubmitButton loading={isPending}>Create organization</SubmitButton>
      </form>

        <p className="mt-6 text-center text-sm text-gray-600">
          Already have an organization?{" "}
          <Link href="/dashboard" className="text-blue-600 hover:text-blue-500 font-medium">
            Go to dashboard
          </Link>
        </p>
    </div>
  );
}
