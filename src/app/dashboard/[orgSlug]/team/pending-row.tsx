"use client";

import { useActionState } from "react";
import { revokeInviteFormAction, resendInviteFormAction } from "./actions";
import { Button } from "@/components/ui/Button";

interface PendingRowProps {
  orgSlug: string;
  invitation: {
    id: string;
    email: string;
    role: string;
    expiresAt: Date;
  };
}

export function PendingRow({ orgSlug, invitation }: PendingRowProps) {
  const [revokeState, revokeAction, isRevoking] = useActionState(revokeInviteFormAction, null);
  const [resendState, resendAction, isResending] = useActionState(resendInviteFormAction, null);

  return (
    <div className="flex items-center gap-2">
      <form action={resendAction}>
        <input type="hidden" name="orgSlug" value={orgSlug} />
        <input type="hidden" name="invitationId" value={invitation.id} />
        <Button
          variant="glass"
          type="submit"
          disabled={isResending}
          className="text-xs px-2.5 py-1.5"
        >
          {isResending ? "Sending…" : "Resend"}
        </Button>
      </form>
      {resendState?.ok && resendState?.link && (
        <div className="flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-[#DCFCE7] text-[10px] font-medium text-[#166534] border-[#86EFAC]">
          Sent
        </div>
      )}
      {resendState?.error && (
        <span className="text-xs text-[#D97706]">{resendState.error}</span>
      )}
      <form action={revokeAction}>
        <input type="hidden" name="orgSlug" value={orgSlug} />
        <input type="hidden" name="invitationId" value={invitation.id} />
        <Button
          variant="danger"
          type="submit"
          disabled={isRevoking}
          className="text-xs px-2.5 py-1.5"
        >
          {isRevoking ? "Revoking…" : "Revoke"}
        </Button>
      </form>
      {revokeState?.ok && (
        <span className="text-xs text-[#166534]">Revoked</span>
      )}
    </div>
  );
}
