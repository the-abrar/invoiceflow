// src/lib/session.ts
// Server-only session helper. Resolves the authenticated user from the
// NextAuth session AND confirms the User row still exists in the database.
//
// A JWT can outlive its user row (e.g. the user was deleted in Prisma Studio
// while the browser still holds a valid cookie). This returns `null`-like
// states so callers can send the person to a clear-session route instead of
// letting Prisma throw a foreign-key error.

import { auth } from "@/lib/auth";
import { db } from "@/lib/db";

export type SessionUser = {
  id: string;
  name: string | null;
  email: string;
};

export type SessionState =
  | { kind: "authenticated"; user: SessionUser }
  | { kind: "stale" } // session cookie present, but the User row is gone
  | { kind: "unauthenticated" }; // no session at all

/**
 * Returns the authenticated user if the session is valid and the User row
 * exists. Returns `{ kind: "stale" }` when a session exists but the user was
 * deleted, and `{ kind: "unauthenticated" }` when there is no session.
 * Server components and server actions only.
 */
export async function getSessionUser(): Promise<SessionState> {
  const session = await auth();

  if (!session?.user) {
    return { kind: "unauthenticated" };
  }

  const user = await db.user.findUnique({
    where: { id: session.user.id },
    select: { id: true, name: true, email: true },
  });

  if (!user) {
    return { kind: "stale" };
  }

  return { kind: "authenticated", user: { id: user.id, name: user.name, email: user.email } };
}
