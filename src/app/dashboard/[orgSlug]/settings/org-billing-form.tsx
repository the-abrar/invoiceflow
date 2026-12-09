"use client";

import { useActionState, useState } from "react";
import { updateOrgBillingDetailsAction } from "./actions";
import { FormField } from "@/components/FormField";
import { Button } from "@/components/ui/Button";

interface OrgBillingFormProps {
  orgSlug: string;
  isOwner: boolean;
  defaultLegalName: string | null | undefined;
  defaultAddress: string | null | undefined;
  defaultVatNumber: string | null | undefined;
  defaultContactEmail: string | null | undefined;
  defaultPhone: string | null | undefined;
}

export function OrgBillingForm({
  orgSlug,
  isOwner,
  defaultLegalName,
  defaultAddress,
  defaultVatNumber,
  defaultContactEmail,
  defaultPhone,
}: OrgBillingFormProps) {
  const [legalName, setLegalName] = useState(defaultLegalName ?? "");
  const [address, setAddress] = useState(defaultAddress ?? "");
  const [vatNumber, setVatNumber] = useState(defaultVatNumber ?? "");
  const [contactEmail, setContactEmail] = useState(defaultContactEmail ?? "");
  const [phone, setPhone] = useState(defaultPhone ?? "");

  const [state, formAction, isPending] = useActionState(
    updateOrgBillingDetailsAction.bind(null, orgSlug),
    { fieldErrors: undefined, message: undefined }
  );

  return (
    <form action={formAction} className="space-y-3 w-full max-w-md">
      <FormField
        id="org-legal-name"
        label="Legal name"
        type="text"
        value={legalName}
        onChange={(event) => setLegalName(event.target.value)}
        error={state.fieldErrors?.legalName}
        required={isOwner}
        disabled={!isOwner}
      />
      <FormField
        id="org-address"
        label="Address"
        type="text"
        value={address}
        onChange={(event) => setAddress(event.target.value)}
        error={state.fieldErrors?.address}
        disabled={!isOwner}
      />
      <FormField
        id="org-vat-number"
        label="VAT number"
        type="text"
        value={vatNumber}
        onChange={(event) => setVatNumber(event.target.value)}
        error={state.fieldErrors?.vatNumber}
        disabled={!isOwner}
      />
      <FormField
        id="org-contact-email"
        label="Contact email"
        type="email"
        value={contactEmail}
        onChange={(event) => setContactEmail(event.target.value)}
        error={state.fieldErrors?.contactEmail}
        disabled={!isOwner}
      />
      <FormField
        id="org-phone"
        label="Phone"
        type="tel"
        value={phone}
        onChange={(event) => setPhone(event.target.value)}
        error={state.fieldErrors?.phone}
        disabled={!isOwner}
      />
      <Button loading={isPending} disabled={!isOwner} variant="accent" type="submit">
        {isOwner ? "Save business details" : "Read-only (owner only)"}
      </Button>
      {state.error && (
        <span className="text-xs text-red-600">{state.error}</span>
      )}
      {state.message && !state.error && (
        <span className="text-xs text-green-600">{state.message}</span>
      )}
      {Object.values(state.fieldErrors ?? {}).flat().map((msg) => (
        <span key={msg} className="text-xs text-red-600">{msg}</span>
      ))}
    </form>
  );
}
