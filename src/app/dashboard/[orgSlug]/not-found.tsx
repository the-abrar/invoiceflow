import Link from "next/link";
import { logoutAction } from "@/app/(auth)/actions";

export default function OrgNotFound() {
  return (
    <div className="min-h-screen bg-background flex items-center justify-center p-4">
      <div className="bg-card p-8 rounded-2xl shadow-sm border border-border max-w-md w-full text-center">
        <h2 className="font-display text-lg font-bold tracking-tight text-charcoal mb-2">Organization not found</h2>
        <p className="text-foreground/50 text-sm mb-6">
          You don&apos;t have access to this organization, or it doesn&apos;t exist.
        </p>
        <div className="space-y-3">
          <Link
            href="/dashboard"
            className="inline-flex items-center text-sm text-sage hover:underline transition-transform duration-100 active:scale-[0.98]"
          >
            <span className="mr-2">←</span> Back to dashboard
          </Link>
          <form action={logoutAction} className="inline-block">
            <button
              type="submit"
              className="text-sm text-red-600 hover:bg-red-50 rounded-xl px-3 py-2 inline-flex items-center justify-center transition-transform duration-100 active:scale-[0.98]"
            >
              <span className="mr-2">→</span> Log out
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
