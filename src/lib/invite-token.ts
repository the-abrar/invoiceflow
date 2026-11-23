// src/lib/invite-token.ts
// Pure token utilities for the team invite flow.
//
// Security: the raw invite token only exists in the emailed link and in the
// one-time "copy link" result returned right after creation. The Invitation
// table stores only the SHA-256 hash of the token (column name stays `token`).
// A DB leak must not leak usable invite links.

import { randomBytes, createHash } from "crypto";

export const INVITE_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

export function generateInviteToken(): { raw: string; hash: string } {
  const raw = randomBytes(32).toString("base64url");
  const hash = hashInviteToken(raw);
  return { raw, hash };
}

export function hashInviteToken(raw: string): string {
  return createHash("sha256").update(raw).digest("hex");
}

export function isInviteExpired(expiresAt: Date | string, now: Date = new Date()): boolean {
  return new Date(expiresAt).getTime() <= now.getTime();
}

export function maskEmail(email: string): string {
  const [local, domain] = email.split("@");
  if (!local || !domain) {
    return "***@***";
  }
  const maskedLocal = local.length <= 2 ? "***" : `${local[0]}***`;
  return `${maskedLocal}@${domain}`;
}
