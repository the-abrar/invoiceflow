import { getSessionUser } from "@/lib/session";
import { hashInviteToken, maskEmail } from "@/lib/invite-token";
import { db } from "@/lib/db";
import { redirect } from "next/navigation";
import Link from "next/link";
import { AcceptForm } from "./accept-form";

interface PageProps {
  params: Promise<{ token: string }>;
}

function InvalidInvitePage() {
  return (
    <div className="min-h-screen bg-gray-50 flex items-center justify-center p-4">
      <div className="bg-white p-8 rounded-lg shadow-sm border border-gray-100 max-w-md w-full">
        <h2 className="text-lg font-bold text-gray-800 mb-2">Invalid invitation</h2>
        <p className="text-gray-500 text-sm mb-6">
          This invitation link is invalid or has already been used.
        </p>
        <Link href="/login" className="inline-flex items-center text-sm text-blue-600 hover:underline">
          <span className="mr-2">←</span> Sign in
        </Link>
      </div>
    </div>
  );
}

function LoggedOutInvitePage({ orgName, token }: { orgName: string; token: string }) {
  const callbackUrl = `/invite/${encodeURIComponent(token)}`;
  return (
    <div className="min-h-screen bg-gray-50 flex items-center justify-center p-4">
      <div className="bg-white p-8 rounded-lg shadow-sm border border-gray-100 max-w-md w-full">
        <h2 className="text-lg font-bold text-gray-800 mb-2">Join {orgName}</h2>
        <p className="text-gray-500 text-sm mb-6">
          You&rsquo;ve been invited to join <strong>{orgName}</strong> on InvoiceFlow. Please sign in or create an account to accept.
        </p>
        <div className="space-y-3">
          <a
            href={`/login?callbackUrl=${encodeURIComponent(callbackUrl)}`}
            className="w-full px-4 py-2 bg-blue-600 text-white rounded-md font-medium text-center hover:bg-blue-700 transition-colors block"
          >
            Sign in
          </a>
          <a
            href={`/register?callbackUrl=${encodeURIComponent(callbackUrl)}`}
            className="w-full px-4 py-2 border border-gray-300 text-gray-700 rounded-md font-medium text-center hover:bg-gray-50 transition-colors block"
          >
            Create an account
          </a>
        </div>
      </div>
    </div>
  );
}

function AlreadyMemberPage({ orgName, orgSlug }: { orgName: string; orgSlug: string }) {
  return (
    <div className="min-h-screen bg-gray-50 flex items-center justify-center p-4">
      <div className="bg-white p-8 rounded-lg shadow-sm border border-gray-100 max-w-md w-full">
        <h2 className="text-lg font-bold text-gray-800 mb-2">Already a member</h2>
        <p className="text-gray-500 text-sm mb-6">
          You are already a member of <strong>{orgName}</strong>.
        </p>
        <Link
          href={`/dashboard/${orgSlug}`}
          className="inline-flex items-center text-sm text-blue-600 hover:underline"
        >
          <span className="mr-2">→</span> Go to organization
        </Link>
      </div>
    </div>
  );
}

function ExpiredInvitePage({ orgName }: { orgName: string }) {
  return (
    <div className="min-h-screen bg-gray-50 flex items-center justify-center p-4">
      <div className="bg-white p-8 rounded-lg shadow-sm border border-gray-100 max-w-md w-full">
        <h2 className="text-lg font-bold text-gray-800 mb-2">Invitation expired</h2>
        <p className="text-gray-500 text-sm mb-6">
          The invitation to join <strong>{orgName}</strong> has expired. Please ask an owner to send you a new invitation.
        </p>
        <Link href="/login" className="inline-flex items-center text-sm text-blue-600 hover:underline">
          <span className="mr-2">←</span> Sign in
        </Link>
      </div>
    </div>
  );
}

function EmailMismatchPage({ orgName, maskedEmail }: { orgName: string; maskedEmail: string }) {
  return (
    <div className="min-h-screen bg-gray-50 flex items-center justify-center p-4">
      <div className="bg-white p-8 rounded-lg shadow-sm border border-gray-100 max-w-md w-full">
        <h2 className="text-lg font-bold text-gray-800 mb-2">Wrong account</h2>
        <p className="text-gray-500 text-sm mb-6">
          This invitation to join <strong>{orgName}</strong> was sent to <strong>{maskedEmail}</strong>, but you&rsquo;re signed in as a different account.
        </p>
        <p className="text-gray-500 text-sm mb-6">
          Please sign out and sign in with the invited email address, or ask an owner to send a new invitation to your current email.
        </p>
        <form action="/api/auth/clear-session">
          <button type="submit" className="text-sm text-red-600 hover:bg-red-50 rounded-md px-3 py-2 inline-flex items-center">
            <span className="mr-2">→</span> Log out
          </button>
        </form>
      </div>
    </div>
  );
}

export default async function InvitePage({ params }: PageProps) {
  const { token } = await params;
  const tokenHash = hashInviteToken(token);

  // Look up the invitation by token hash (raw db: acceptance is cross-tenant).
  const invitation = await db.invitation.findUnique({
    where: { token: tokenHash },
    select: {
      id: true,
      email: true,
      role: true,
      expiresAt: true,
      acceptedAt: true,
      orgId: true,
      org: { select: { id: true, name: true, slug: true } },
    },
  });

  if (!invitation) {
    return <InvalidInvitePage />;
  }

  const sessionState = await getSessionUser();

  if (sessionState.kind === "stale") {
    redirect("/api/auth/clear-session");
  }

  if (sessionState.kind === "unauthenticated") {
    return <LoggedOutInvitePage orgName={invitation.org.name} token={token} />;
  }

  const userEmail = sessionState.user.email.toLowerCase();
  const invitedEmail = invitation.email.toLowerCase();

  if (invitation.acceptedAt !== null) {
    return <AlreadyMemberPage orgName={invitation.org.name} orgSlug={invitation.org.slug} />;
  }

  if (invitation.expiresAt.getTime() <= new Date().getTime()) {
    return <ExpiredInvitePage orgName={invitation.org.name} />;
  }

  // Check if the user is already a member of this org.
  const alreadyMember = await db.membership.findFirst({
    where: { userId: sessionState.user.id, orgId: invitation.orgId },
    select: { id: true, role: true },
  });

  if (alreadyMember) {
    return <AlreadyMemberPage orgName={invitation.org.name} orgSlug={invitation.org.slug} />;
  }

  if (invitedEmail !== userEmail) {
    return <EmailMismatchPage orgName={invitation.org.name} maskedEmail={maskEmail(invitation.email)} />;
  }

  // Matching email, valid pending invite → show accept form.
  return <AcceptForm orgName={invitation.org.name} role={invitation.role} token={token} />;
}
