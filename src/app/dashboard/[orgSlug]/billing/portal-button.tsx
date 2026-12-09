"use client";

// src/app/dashboard/[orgSlug]/billing/portal-button.tsx
// "Manage subscription" button: opens the Stripe Customer Portal.

import { useActionState } from "react";
import { Button } from "@/components/ui/Button";
import { openPortalAction } from "./actions";

interface ManagePortalButtonProps {
  orgSlug: string;
}

export function ManagePortalButton({ orgSlug }: ManagePortalButtonProps) {
  const serverAction = openPortalAction.bind(null, orgSlug);
  const [state, formAction, isPending] = useActionState(serverAction, null);

  return (
    <form action={formAction} className="space-y-2">
      {state && !state.ok && state.message && (
        <p className="text-sm text-[#D97706]">{state.message}</p>
      )}
      <Button variant="accent" loading={isPending} disabled={isPending} type="submit">
        Manage subscription
      </Button>
    </form>
  );
}
