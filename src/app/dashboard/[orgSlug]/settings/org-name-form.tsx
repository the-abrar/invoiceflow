"use client";

import { useActionState, useState } from "react";
import type { ActionState } from "./actions";
import { updateOrgNameAction } from "./actions";
import { FormField } from "@/components/FormField";
import { SubmitButton } from "@/components/SubmitButton";

interface OrgNameFormProps {
  orgSlug: string;
  isOwner: boolean;
  defaultName: string;
}

export function OrgNameForm({ orgSlug, isOwner, defaultName }: OrgNameFormProps) {
  const [name, setName] = useState(defaultName);
  const [state, formAction, isPending] = useActionState(
    (prevState: ActionState | undefined, formData: FormData) =>
      updateOrgNameAction(orgSlug, prevState, formData),
    { fieldErrors: undefined, message: undefined }
  );

  return (
    <form action={formAction} className="flex items-center gap-3 w-full max-w-md">
      <FormField
        id="org-name"
        label="Organization name"
        type="text"
        value={name}
        onChange={(event) => setName(event.target.value)}
        error={state.fieldErrors?.name}
        required
        disabled={!isOwner}
      />
      <SubmitButton loading={isPending} disabled={!isOwner}>
        {isOwner ? "Save" : "Read-only (owner only)"}
      </SubmitButton>
      {state.error && (
        <span className="text-xs text-red-600">{state.error}</span>
      )}
      {state.message && !state.error && (
        <span className="text-xs text-green-600">{state.message}</span>
      )}
      {state.fieldErrors?.name && (
        <span className="text-xs text-red-600">{state.fieldErrors.name.join(", ")}</span>
      )}
    </form>
  );
}
