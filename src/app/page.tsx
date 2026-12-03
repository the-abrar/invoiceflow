// src/app/page.tsx
// Recruiter-friendly landing page. Real features only; no testimonials,
// fake numbers, external images, fonts, or trackers.
import Link from "next/link";
import { auth } from "@/lib/auth";
import { startDemoAction } from "@/app/demo/actions";
import { getEnv } from "@/lib/env";
import { db } from "@/lib/db";

async function getDbStatus(): Promise<"ok" | "error"> {
  try {
    await db.$queryRaw`SELECT 1`;
    return "ok";
  } catch {
    return "error";
  }
}

const FEATURES = [
  {
    name: "Multi-tenant workspaces",
    description: "Separate organizations with roles (OWNER / MEMBER) and per-org billing currency.",
  },
  {
    name: "Clients and invoices",
    description: "Manage clients and send invoices in GBP, USD or EUR with VAT, line items, and PDF export.",
  },
  {
    name: "Invitations",
    description: "Invite teammates with a one-time link; pending invites show in the Team page.",
  },
  {
    name: "Online payments",
    description: "Customers can pay invoices online via Stripe Checkout in test mode.",
  },
  {
    name: "Subscriptions",
    description: "Pro plan subscription via Stripe, driven by verified webhooks only.",
  },
  {
    name: "Dashboard and revenue chart",
    description: "KPIs and a 12-month revenue chart scoped to your organization.",
  },
];

const STEPS = [
  { title: "Create your workspace", description: "Sign up and your organization is ready in seconds." },
  { title: "Add clients and send invoices", description: "Raise invoices in GBP, USD or EUR with VAT and line items." },
  { title: "Get paid online", description: "Share a public invoice link and accept payment by card (test mode)." },
];

const TECH = ["Next.js 15 App Router", "TypeScript", "Tailwind CSS", "Prisma", "Neon Postgres", "Auth.js", "Resend", "Stripe", "Recharts"];

async function startDemoFormAction(): Promise<void> {
  await startDemoAction();
}

export default async function Home() {
  const [session, status] = await Promise.all([auth(), getDbStatus()]);
  const env = getEnv();
  const demoEnabled = env.DEMO_ENABLED === "true";
  const loggedIn = !!session?.user;

  return (
    <main className="min-h-screen flex flex-col bg-white text-gray-900">
      {/* Header / nav */}
      <header className="border-b border-gray-100 bg-white">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex justify-between items-center py-4">
            <Link href="/" className="text-xl font-bold tracking-tight">
              InvoiceFlow
            </Link>
            <div className="flex items-center gap-3">
              {loggedIn ? (
                <Link
                  href="/dashboard"
                  className="px-4 py-2 bg-blue-600 text-white rounded-md font-medium hover:bg-blue-700 transition-colors"
                >
                  Go to dashboard
                </Link>
              ) : (
                <>
                  <Link
                    href="/login"
                    className="px-4 py-2 text-gray-700 rounded-md hover:bg-gray-50 transition-colors"
                  >
                    Log in
                  </Link>
                  <Link
                    href="/register"
                    className="px-4 py-2 border border-gray-300 text-gray-700 rounded-md font-medium hover:bg-gray-50 transition-colors"
                  >
                    Register
                  </Link>
                </>
              )}
            </div>
          </div>
        </div>
      </header>

      <div className="flex-1">
        {/* Hero */}
        <section className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-12 sm:py-20 text-center">
          <h1 className="text-3xl sm:text-5xl font-bold tracking-tight mb-4">
            InvoiceFlow
          </h1>
          <p className="text-lg sm:text-xl text-gray-600 mb-8 max-w-2xl mx-auto">
            Multi-tenant B2B invoicing for modern teams. Send invoices, accept online payments,
            and track revenue &mdash; all in one workspace.
          </p>
          <div className="flex flex-col sm:flex-row items-center justify-center gap-3">
            {demoEnabled ? (
              <form action={startDemoFormAction}>
                <button
                  type="submit"
                  className="px-6 py-3 bg-blue-600 text-white rounded-md font-medium hover:bg-blue-700 transition-colors"
                >
                  Try the demo
                </button>
              </form>
            ) : null}
            <Link
              href="/register"
              className="px-6 py-3 border border-gray-300 text-gray-700 rounded-md font-medium hover:bg-gray-50 transition-colors"
            >
              Register
            </Link>
          </div>
        </section>

        {/* How it works */}
        <section className="py-12 border-y border-gray-100">
          <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8">
            <h2 className="text-xl font-bold mb-8 text-center">How it works</h2>
            <ol className="grid sm:grid-cols-3 gap-8 text-center">
              {STEPS.map((step, i) => (
                <li key={i}>
                  <div className="mx-auto w-10 h-10 rounded-full bg-blue-600 text-white flex items-center justify-center text-sm font-bold mb-3">
                    {String(i + 1)}
                  </div>
                  <h3 className="font-semibold mb-2">{step.title}</h3>
                  <p className="text-sm text-gray-600">{step.description}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        {/* Features */}
        <section className="py-12">
          <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8">
            <h2 className="text-xl font-bold mb-8 text-center">Features</h2>
            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-6">
              {FEATURES.map((feature, i) => (
                <div key={i} className="p-4 border border-gray-100 rounded-lg">
                  <h3 className="font-semibold mb-2">{feature.name}</h3>
                  <p className="text-sm text-gray-600">{feature.description}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Built with */}
        <section className="py-12 bg-gray-50">
          <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8">
            <h2 className="text-xl font-bold mb-6 text-center">Built with</h2>
            <p className="text-sm text-gray-500 text-center mb-8">
              No external fonts, images, or trackers.
            </p>
            <div className="flex flex-wrap justify-center gap-2">
              {TECH.map((t, i) => (
                <span key={i} className="text-xs text-gray-600">
                  {t}{i < TECH.length - 1 ? " &middot; " : ""}
                </span>
              ))}
            </div>
          </div>
        </section>

        {/* Honesty note */}
        <section className="py-12">
          <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8">
            <div className="border border-gray-100 rounded-lg p-6 bg-gray-50">
              <p className="text-sm text-gray-600">
                <strong>Test mode, fake data.</strong> The live site runs Stripe in test mode only.
                The one-click demo creates a temporary workspace populated with fake data that
                expires after 24 hours. No real payments are processed.
              </p>
            </div>
          </div>
        </section>
      </div>

      {/* Footer */}
      <footer className="border-t border-gray-100 bg-white mt-auto">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
          <div className="flex flex-col sm:flex-row justify-between items-center gap-4 text-xs text-gray-500">
            <p>
              InvoiceFlow &middot; Open source on{" "}
              <Link
                href="https://github.com/the-abrar/invoiceflow"
                className="text-gray-600 hover:underline"
              >
                GitHub
              </Link>
            </p>
            <p>
              System status:{" "}
              <span className={`font-semibold ${status === "ok" ? "text-green-600" : "text-red-600"}`}>
                {status === "ok" ? "operational" : "degraded"}
              </span>
            </p>
          </div>
        </div>
      </footer>
    </main>
  );
}
