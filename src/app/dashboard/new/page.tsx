import { getSessionUser } from "@/lib/session";
import { redirect } from "next/navigation";
import { logoutAction } from "@/app/(auth)/actions";
import { NewOrgForm } from "./new-org-form";
import { Button } from "@/components/ui/Button";

export default async function NewOrgPage() {
  const sessionState = await getSessionUser();
  if (sessionState.kind === "stale") {
    redirect("/api/auth/clear-session");
  }
  if (sessionState.kind === "unauthenticated") {
    redirect("/login");
  }

  return (
    <div className="min-h-screen p-4">
      <div className="max-w-md mx-auto">
        <div className="flex items-center justify-between mb-6">
          <div>
            <h1 className="font-display text-2xl font-bold tracking-tight text-[#111111] mb-1">
              Create your organization
            </h1>
            <p className="text-sm text-[#6B7280]">{sessionState.user.email}</p>
          </div>
          <form action={logoutAction} className="inline">
            <Button variant="danger" type="submit" className="text-xs px-3 py-2">
              Log out
            </Button>
          </form>
        </div>

        <NewOrgForm />
      </div>
    </div>
  );
}
