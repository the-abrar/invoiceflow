import { getSessionUser } from "@/lib/session";
import { redirect } from "next/navigation";
import { logoutAction } from "@/app/(auth)/actions";
import { NewOrgForm } from "./new-org-form";

export default async function NewOrgPage() {
  const sessionState = await getSessionUser();
  if (sessionState.kind === "stale") {
    redirect("/api/auth/clear-session");
  }
  if (sessionState.kind === "unauthenticated") {
    redirect("/login");
  }

  return (
    <div className="min-h-screen bg-gray-50 p-4">
      <div className="max-w-md mx-auto">
        <div className="flex items-center justify-between mb-6">
          <div>
            <h1 className="text-2xl font-bold text-gray-800 mb-1">
              Create your organization
            </h1>
            <p className="text-sm text-gray-500">{sessionState.user.email}</p>
          </div>
          <form action={logoutAction} className="inline">
            <button type="submit" className="text-sm text-red-600 hover:bg-red-50 rounded-md px-3 py-2">
              Log out
            </button>
          </form>
        </div>

        <NewOrgForm />
      </div>
    </div>
  );
}
