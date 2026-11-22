import { auth } from "@/lib/auth";
import { logoutAction } from "@/app/(auth)/actions";

export default async function DashboardPage() {
  const session = await auth();

  if (!session?.user) {
    return null; // middleware handles redirect
  }

  return (
    <div className="min-h-screen bg-gray-50 p-4">
      <div className="max-w-2xl mx-auto bg-white p-8 rounded-lg shadow-md">
        <h1 className="text-2xl font-bold text-gray-800 mb-6">Dashboard</h1>
        <p className="mb-6">Welcome, <span className="font-medium">{session.user.name}</span> ({session.user.email})</p>

        <form action={logoutAction} className="mt-4 inline-block">
          <button type="submit" className="px-4 py-2 bg-red-600 text-white rounded-md font-medium hover:bg-red-700 transition-colors">
            Logout
          </button>
        </form>

        <p className="mt-8 text-sm text-gray-500">
          TODO: Day 3 - redirect to /dashboard/[orgSlug] with organization context
        </p>
      </div>
    </div>
  );
}
