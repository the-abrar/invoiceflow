import Link from "next/link";
import { db } from "@/lib/db";
import { auth } from "@/lib/auth";

async function getDbStatus(): Promise<"ok" | "error"> {
  try {
    await db.$queryRaw`SELECT 1`;
    return "ok";
  } catch {
    return "error";
  }
}

export default async function Home() {
  const [status, session] = await Promise.all([getDbStatus(), auth()]);

  return (
    <main className="min-h-screen flex flex-col items-center justify-center p-8">
      <div className="flex justify-end w-full max-w-4xl mb-6">
        <div className="flex gap-2">
          {session?.user ? (
            <Link href="/dashboard" className="px-4 py-2 bg-blue-600 text-white rounded-md font-medium hover:bg-blue-700 transition-colors">
              Dashboard
            </Link>
          ) : (
            <>
              <Link href="/login" className="px-4 py-2 bg-blue-600 text-white rounded-md font-medium hover:bg-blue-700 transition-colors">
                Log in
              </Link>
              <Link href="/register" className="px-4 py-2 border border-gray-300 text-gray-700 rounded-md font-medium hover:bg-gray-50 transition-colors">
                Register
              </Link>
            </>
          )}
        </div>
      </div>
      <h1 className="text-4xl font-bold tracking-tight mb-4">InvoiceFlow</h1>
      <p className="text-lg text-muted-foreground mb-8 max-w-2xl text-center">
        Multi-tenant B2B invoicing for modern teams.
      </p>
      <div className="flex items-center gap-2 px-3 py-1 rounded-full border">
        <span
          className={`w-2 h-2 rounded-full ${
            status === "ok" ? "bg-green-500" : "bg-red-500"
          }`}
        />
        <span className="text-xs font-medium">
          System status: {status === "ok" ? "operational" : "degraded"}
        </span>
      </div>
    </main>
  );
}
