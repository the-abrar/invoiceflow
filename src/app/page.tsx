import { db } from "@/lib/db";

async function getDbStatus(): Promise<"ok" | "error"> {
  try {
    await db.$queryRaw`SELECT 1`;
    return "ok";
  } catch {
    return "error";
  }
}

export default async function Home() {
  const status = await getDbStatus();

  return (
    <main className="min-h-screen flex flex-col items-center justify-center p-8">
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
