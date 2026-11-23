import { signOut } from "@/lib/auth";
import { NextResponse, type NextRequest } from "next/server";

/**
 * Clears the NextAuth session cookie and redirects to /login with a
 * "session expired" notice. Used when a JWT session exists but the User row
 * has been deleted (stale session). Server components cannot clear cookies,
 * so this route handler performs the sign-out.
 *
 * Cannot loop: /login does not redirect back here, and signOut is a no-op
 * when there is no session.
 */
export async function GET(request: NextRequest) {
  // `redirect: false` clears the session cookie via the cookie jar without
  // throwing a redirect, so we can issue our own redirect response below.
  await signOut({ redirect: false });
  return NextResponse.redirect(new URL("/login?reason=session-expired", request.url));
}
