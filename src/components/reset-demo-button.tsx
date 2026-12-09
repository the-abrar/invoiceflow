"use client";

// src/components/reset-demo-button.tsx
// "Reset Demo Data": wipes and re-seeds the demo workspace, then refreshes
// the page so the visitor sees fresh sample data immediately.
import { useActionState, useEffect } from "react";
import { useRouter } from "next/navigation";

import { resetDemoFormAction } from "@/app/demo/actions";
import { Button } from "@/components/ui/Button";

interface ResetDemoButtonProps {
  orgSlug: string;
}

export function ResetDemoButton({ orgSlug }: ResetDemoButtonProps) {
  const [state, formAction, isPending] = useActionState(
    async (_state: { ok: boolean } | null, formData: FormData) => {
      void _state;
      formData.set("orgSlug", orgSlug);
      await resetDemoFormAction(formData);
      return { ok: true };
    },
    null,
  );
  const router = useRouter();

  useEffect(() => {
    if (state != null && state.ok) {
      router.refresh();
    }
  }, [state, router]);

  return (
    <form action={formAction}>
      <Button
        variant="glass"
        type="submit"
        disabled={isPending}
      >
        {isPending ? "Resetting…" : "Reset Demo Data"}
      </Button>
    </form>
  );
}
