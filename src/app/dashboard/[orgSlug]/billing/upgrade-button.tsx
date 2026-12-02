"use client";

// src/app/dashboard/[orgSlug]/billing/upgrade-button.tsx
// "Upgrade to Pro" button: posts startCheckoutAction and shows a pending state.
// No double submit while pending.

import { useActionState } from "react";
import { SubmitButton } from "@/components/SubmitButton";
import { startCheckoutAction } from "./actions";

interface UpgradeToProButtonProps {
  orgSlug: string;
}

export function UpgradeToProButton({ orgSlug }: UpgradeToProButtonProps) {
  const serverAction = startCheckoutAction.bind(null, orgSlug);
  const [state, formAction, isPending] = useActionState(serverAction, null);

  return (
    <form action={formAction} className="space-y-2">
      {state && !state.ok && state.message && (
        <p className="text-sm text-red-600">{state.message}</p>
      )}
      <SubmitButton loading={isPending} disabled={isPending}>
        Upgrade to Pro
      </SubmitButton>
    </form>
  );
}
