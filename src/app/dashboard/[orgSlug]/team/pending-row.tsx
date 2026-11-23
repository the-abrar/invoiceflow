"use client";

import { useActionState } from "react";
import { revokeInviteFormAction, resendInviteFormAction } from "./actions";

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
        <button
          type="submit"
          disabled={isResending}
          className="text-xs text-blue-600 hover:bg-blue-50 rounded px-2 py-1 disabled:text-gray-400"
        >
          {isResending ? "Sending..." : "Resend"}
        </button>
      </form>
      {resendState?.ok && resendState?.link && (
        <div className="flex items-center gap-1 px-2 py-1 bg-green-50 rounded text-xs text-green-700">
          Sent
        </div>
      )}
      {resendState?.error && (
        <span className="text-xs text-red-600">{resendState.error}</span>
      )}
      <form action={revokeAction}>
        <input type="hidden" name="orgSlug" value={orgSlug} />
        <input type="hidden" name="invitationId" value={invitation.id} />
        <button
          type="submit"
          disabled={isRevoking}
          className="text-xs text-red-600 hover:bg-red-50 rounded px-2 py-1 disabled:text-gray-400"
        >
          {isRevoking ? "Revoking..." : "Revoke"}
        </button>
      </form>
      {revokeState?.ok && (
        <span className="text-xs text-green-600">Revoked</span>
      )}
    </div>
  );
}
