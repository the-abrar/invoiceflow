"use client";

// src/app/dashboard/[orgSlug]/clients/client-form.tsx
// Shared create/edit client form. Uses useActionState; inputs are uncontrolled
// (defaultValue) so typed values survive re-renders. The server action is
// imported directly into this client component and bound with only serializable
// props (orgSlug / clientId), so no function closure crosses the server/client
// boundary.
import { useActionState } from "react";
import { FormField, SubmitButton } from "@/components/FormField";
import { createClientAction, updateClientAction } from "./actions";

interface ClientFormProps {
  mode: "create" | "edit";
  orgSlug: string;
  clientId?: string;
  client?: {
    id: string;
    name: string;
    email: string;
    phone: string | null;
    vatNumber: string | null;
    address: string | null;
    notes: string | null;
  } | null;
}

export function ClientForm({ mode, orgSlug, clientId, client }: ClientFormProps) {
  const serverAction =
    mode === "create"
      ? createClientAction.bind(null, orgSlug)
      : updateClientAction.bind(null, orgSlug, clientId!);

  const [state, formAction, isPending] = useActionState(serverAction, null);

  return (
    <form action={formAction} className="space-y-4 bg-card p-6 rounded-2xl border border-border shadow-sm">
      <h2 className="font-display text-lg font-bold tracking-tight text-charcoal">{mode === "create" ? "New client" : "Edit client"}</h2>

      {mode === "create" && state?.duplicateEmail && (
        <div className="bg-mint border border-sage-light text-charcoal rounded-xl p-4">
          <p className="text-sm font-medium">
            A client with this email already exists in this organization.
          </p>
          <p className="text-sm mt-1 text-foreground/60">Create anyway to allow a duplicate email within this organization.</p>
          <button
            type="submit"
            name="confirmDuplicate"
            value="true"
            disabled={isPending}
            className="mt-3 inline-flex items-center gap-1 text-sm font-medium text-charcoal underline underline-offset-4 hover:text-charcoal"
          >
            <span>Create anyway</span>
            {isPending ? <span className="animate-spin">↻</span> : null}
          </button>
        </div>
      )}

      <FormField
        id="name"
        label="Client name"
        defaultValue={client?.name ?? ""}
        error={state?.fieldErrors?.name}
        autoComplete="off"
      />
      <FormField
        id="email"
        label="Email"
        type="email"
        defaultValue={client?.email ?? ""}
        error={state?.fieldErrors?.email}
        autoComplete="email"
      />
      <FormField
        id="phone"
        label="Phone number"
        defaultValue={client?.phone ?? ""}
        error={state?.fieldErrors?.phone}
        required={false}
        autoComplete="tel"
        placeholder="+44 20 7946 0958"
      />
      <FormField
        id="vatNumber"
        label="VAT number"
        defaultValue={client?.vatNumber ?? ""}
        error={state?.fieldErrors?.vatNumber}
        required={false}
        autoComplete="off"
        placeholder="GB 123 4567 89"
      />
      <FormField
        id="address"
        label="Address"
        defaultValue={client?.address ?? ""}
        error={state?.fieldErrors?.address}
        required={false}
        autoComplete="off"
      />
      <FormField
        id="notes"
        label="Notes"
        defaultValue={client?.notes ?? ""}
        error={state?.fieldErrors?.notes}
        required={false}
        autoComplete="off"
      />

      <SubmitButton loading={isPending}>{mode === "create" ? "Create client" : "Update client"}</SubmitButton>

      {state?.ok && state?.message && (
        <p className="text-sm text-green-600">{state.message}</p>
      )}
    </form>
  );
}
