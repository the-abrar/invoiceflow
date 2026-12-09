// src/app/page.tsx
// Recruiter-friendly landing page. Real features only; no testimonials,
// fake numbers, external images, fonts, or trackers.
import Link from "next/link";
import { auth } from "@/lib/auth";
import { DemoLaunchButton } from "@/components/demo-launch-button";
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

export default async function Home() {
  const [session, status] = await Promise.all([auth(), getDbStatus()]);
  const loggedIn = !!session?.user;

  return (
    <main className="min-h-screen flex flex-col">
      {/* Header / nav */}
      <header className="border-b border-white/75 bg-white/60 backdrop-blur-2xl sticky top-0 z-20">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex justify-between items-center py-4">
            <Link href="/" className="font-display text-xl font-bold tracking-tight text-[#0F0F0F]">
              InvoiceFlow
            </Link>
            <div className="flex items-center gap-3">
              <DemoLaunchButton
                className="bg-[#8BA66B] text-[#0F0F0F] hover:bg-[#7A965A] rounded-full px-4 py-2 text-sm font-medium shadow-sm"
              />
              {loggedIn ? (
                <Link
                  href="/dashboard"
                  className="inline-flex items-center justify-center gap-2 min-h-[40px] px-5 py-2.5 rounded-xl text-sm font-medium whitespace-nowrap bg-[#0F0F0F] text-white hover:bg-[#262626] active:scale-[0.99] shadow-sm transition-all cursor-pointer"
                >
                  Go to dashboard
                </Link>
              ) : (
                <>
                  <Link
                    href="/login"
                    className="inline-flex items-center justify-center gap-2 min-h-[38px] px-4 py-2 rounded-xl text-sm font-medium whitespace-nowrap bg-white/75 hover:bg-white text-[#0F0F0F] border border-black/10 backdrop-blur-md shadow-2xs transition-all cursor-pointer"
                  >
                    Log in
                  </Link>
                  <Link
                    href="/register"
                    className="inline-flex items-center justify-center gap-2 min-h-[40px] px-5 py-2.5 rounded-xl text-sm font-medium whitespace-nowrap bg-[#0F0F0F] text-white hover:bg-[#262626] active:scale-[0.99] shadow-sm transition-all cursor-pointer"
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
        <section className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-12 sm:py-24 text-center">
          <h1 className="font-display text-4xl sm:text-6xl font-bold tracking-tight mb-6 text-[#0F0F0F]">
            InvoiceFlow
          </h1>
          <p className="text-lg sm:text-xl text-[#52525B] mb-10 max-w-2xl mx-auto leading-relaxed">
            Multi-tenant B2B invoicing for modern teams. Send invoices, accept online payments,
            and track revenue · all in one workspace.
          </p>
          <div className="flex flex-col sm:flex-row items-center justify-center gap-3">
            {loggedIn ? (
              <Link
                href="/dashboard"
                className="inline-flex items-center justify-center gap-2 min-h-[40px] px-5 py-2.5 rounded-xl text-sm font-medium whitespace-nowrap bg-[#0F0F0F] text-white hover:bg-[#262626] active:scale-[0.99] shadow-sm transition-all cursor-pointer"
              >
                Go to dashboard
              </Link>
            ) : (
              <Link
                href="/register"
                className="inline-flex items-center justify-center gap-2 min-h-[40px] px-5 py-2.5 rounded-xl text-sm font-medium whitespace-nowrap bg-[#0F0F0F] text-white hover:bg-[#262626] active:scale-[0.99] shadow-sm transition-all cursor-pointer"
              >
                Register
              </Link>
            )}
            <DemoLaunchButton
              className="bg-[#8BA66B] text-[#0F0F0F] hover:bg-[#7A965A] rounded-full px-6 py-3 font-semibold shadow-sm"
            />
          </div>
        </section>

        {/* How it works */}
        <section className="py-16 border-y border-white/60">
          <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8">
            <h2 className="font-display text-xl font-bold tracking-tight mb-10 text-center text-[#0F0F0F]">How it works</h2>
            <ol className="grid sm:grid-cols-3 gap-8 text-center">
              {STEPS.map((step, i) => (
                <li key={i}>
                  <div className="mx-auto w-12 h-12 rounded-full bg-[#8BA66B] text-[#0F0F0F] flex items-center justify-center font-display text-sm font-bold mb-4">
                    {String(i + 1)}
                  </div>
                  <h3 className="font-display font-semibold mb-2 text-[#0F0F0F]">{step.title}</h3>
                  <p className="text-sm text-[#52525B]">{step.description}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        {/* Features */}
        <section className="py-16">
          <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8">
            <h2 className="font-display text-xl font-bold tracking-tight mb-10 text-center text-[#0F0F0F]">Features</h2>
            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-6">
              {FEATURES.map((feature, i) => (
                <div key={i} className="rounded-2xl bg-white/65 backdrop-blur-xl border border-white/75 shadow-[0_8px_30px_rgba(15,15,15,0.04)] p-6">
                  <h3 className="font-display font-semibold mb-2 text-[#0F0F0F]">{feature.name}</h3>
                  <p className="text-sm text-[#52525B]">{feature.description}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Built with */}
        <section className="py-16 rounded-2xl bg-white/65 backdrop-blur-xl border border-white/75 shadow-[0_8px_30px_rgba(15,15,15,0.04)]">
          <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8">
            <h2 className="font-display text-xl font-bold tracking-tight mb-6 text-center text-[#0F0F0F]">Built with</h2>
            <p className="text-sm text-[#52525B] text-center mb-10">
              No external images or trackers. System font stack replaced with Red Hat Display and
              Red Hat Text, served by next/font.
            </p>
            <div className="flex flex-wrap justify-center gap-2">
              {TECH.map((t, i) => (
                <span key={i} className="text-xs text-[#52525B]">
                  {t}{i < TECH.length - 1 ? " · " : ""}
                </span>
              ))}
            </div>
          </div>
        </section>

        {/* Honesty note */}
        <section className="py-16">
          <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8">
            <div className="rounded-2xl border border-white/75 p-6 bg-white/65 backdrop-blur-xl shadow-[0_8px_30px_rgba(15,15,15,0.04)]">
              <p className="text-sm text-[#52525B]">
                <strong className="text-[#0F0F0F]">Test mode, fake data.</strong> The live site runs Stripe in test mode only.
                The one-click demo creates a temporary workspace populated with fake data that
                expires after 24 hours. No real payments are processed.
              </p>
            </div>
          </div>
        </section>
      </div>

      {/* Footer */}
      <footer className="border-t border-white/60 mt-auto">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
          <div className="flex flex-col sm:flex-row justify-between items-center gap-4 text-xs text-[#52525B]">
            <p className="text-[#52525B]">
              InvoiceFlow · Open source on{" "}
              <Link
                href="https://github.com/the-abrar/invoiceflow"
                className="text-[#0F0F0F] hover:underline"
              >
                GitHub
              </Link>
            </p>
            <p>
              System status:{" "}
              <span className={`font-semibold ${status === "ok" ? "text-[#3F5726]" : "text-[#D97706]"}`}>
                {status === "ok" ? "operational" : "degraded"}
              </span>
            </p>
          </div>
        </div>
      </footer>
    </main>
  );
}
