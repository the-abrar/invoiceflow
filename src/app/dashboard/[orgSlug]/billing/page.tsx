import { requireOrgPage } from "@/lib/tenant";
import { getUsage, PRO_PRICE_LABEL } from "@/lib/plan-limits";
import Forbidden from "@/components/Forbidden";
import { PageHeader } from "@/components/PageHeader";
import { UpgradeToProButton } from "./upgrade-button";
import { ManagePortalButton } from "./portal-button";
import { CheckoutStatusPoller } from "./checkout-status-poller";
import { db } from "@/lib/db";
import Link from "next/link";

type CheckoutParam = "success" | "cancelled" | null;

interface PageProps {
  params: Promise<{ orgSlug: string }>;
  searchParams: Promise<{ checkout?: string }>;
}

export async function generateMetadata({ params }: PageProps): Promise<import("next").Metadata> {
  const { orgSlug } = await params;
  return { title: `Billing - ${orgSlug} - InvoiceFlow` };
}

function checkoutParam(raw: string | undefined): CheckoutParam {
  if (raw === "success" || raw === "cancelled") return raw;
  return null;
}

function formatDate(value: Date | string): string {
  return new Date(value).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

export default async function BillingPage({ params, searchParams }: PageProps) {
  const { orgSlug } = await params;
  const guard = await requireOrgPage(orgSlug);
  if (!guard.ok) {
    return <Forbidden orgSlug={guard.orgSlug} />;
  }

  const { org, role } = guard.ctx;
  const isOwner = role === "OWNER";
  const orgId = org.id;

  const { checkout } = await searchParams;
  const flash = checkoutParam(checkout);

  // Demo organizations and orgs without Stripe configured must never throw.
  const isDemoMode = org.isDemo || String(org.slug).startsWith("demo-");
  const stripeConfigured =
    !!process.env.STRIPE_SECRET_KEY?.startsWith("sk_test_") && !!process.env.STRIPE_PRO_PRICE_ID;
  const canManageBilling = isOwner && stripeConfigured && !isDemoMode;

  const orgRecord = await db.organization.findUnique({
    where: { id: orgId },
    select: {
      plan: true,
      isDemo: true,
      stripeCustomerId: true,
      stripeSubscriptionStatus: true,
      currentPeriodEnd: true,
      cancelAtPeriodEnd: true,
    },
  });
  if (!orgRecord) {
    return <Forbidden orgSlug={orgSlug} />;
  }

  const plan = orgRecord.plan as "FREE" | "PRO";
  const isFree = plan === "FREE";

  const usage = await getUsage({ orgId, plan });
  const pct = isFree && usage.limit ? Math.min(100, Math.round((usage.used / usage.limit) * 100)) : 0;

  const monthNames = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const resetsOn = new Date(usage.resetsOn);
  const resetsLabel = `${resetsOn.getUTCDate()} ${monthNames[resetsOn.getUTCMonth()]} ${resetsOn.getUTCFullYear()}`;

  const isPastDue = orgRecord.stripeSubscriptionStatus === "past_due";
  const isCancelAtPeriodEnd = orgRecord.cancelAtPeriodEnd === true;

  const planLabel = isDemoMode ? "Pro Demo Plan" : isFree ? "Free Tier" : "Pro Plan";
  const stripeReady = stripeConfigured && !isDemoMode;

  return (
    <div className="min-h-screen bg-[#F5F5F7]">
      <PageHeader title="Billing" subtitle="Subscription and invoices" />

      {!stripeReady && (
        <div className="max-w-2xl mb-6 rounded-xl border border-[#E5E7EB] bg-[#FEF3C7] p-4 text-sm">
          <p className="font-medium text-[#92400E] mb-1">
            {isDemoMode
              ? "Billing is read-only in the demo workspace."
              : "Stripe is not configured on this workspace."}
          </p>
          <p className="text-[#6B7280]">
            {isDemoMode
              ? "Upgrade and portal actions are disabled until you exit demo mode."
              : "Set STRIPE_SECRET_KEY and STRIPE_PRO_PRICE_ID to enable Pro checkout and the customer portal."}
          </p>
        </div>
      )}

      {flash === "success" && (
        <div className="max-w-2xl mb-6 rounded-xl border border-[#22C55E]/30 bg-[#DCFCE7]/30 text-[#166534] p-3 text-sm">
          <p>Thanks! Your plan updates in a few seconds once Stripe confirms.</p>
          <CheckoutStatusPoller plan={plan} />
          <Link
            href={`/dashboard/${orgSlug}/billing`}
            className="mt-2 inline-flex items-center gap-1 text-[#16A34A] text-sm hover:underline"
          >
            <span>↻</span> Refresh
          </Link>
        </div>
      )}

      {flash === "cancelled" && (
        <div className="max-w-2xl mb-6 rounded-xl border border-[#E5E7EB] bg-[#F3F4F6] p-3 text-sm text-[#6B7280]">
          Checkout was cancelled. No changes were made to your plan.
        </div>
      )}

      <div className="max-w-2xl">
        <div className="rounded-xl border border-[#E5E7EB] bg-white shadow-[0_1px_2px_rgba(0,0,0,0.03)] p-6 mb-6">
          <h2 className="text-sm font-semibold text-[#111111] mb-3">Current plan</h2>
          <div className="flex items-center gap-3 mb-4">
            <span className={`px-2.5 py-0.5 rounded text-xs font-medium ${
              isFree ? "bg-[#111111] text-white" : "bg-[#22C55E] text-[#111111]"
            }`}>
              {planLabel}
            </span>
            <span className="text-sm text-[#6B7280]">Organization plan</span>
          </div>

          {isFree ? (
            <>
              <div className="mb-4">
                <div className="flex justify-between text-sm mb-1">
                  <span className="text-[#6B7280]">Invoices this month</span>
                  <span className="font-medium text-[#111111]">{usage.used} of {usage.limit}</span>
                </div>
                <div className="w-full bg-[#F3F4F6] rounded-full h-2">
                  <div
                    className="bg-[#22C55E] h-2 rounded-full"
                    style={{ width: `${pct}%` }}
                    role="progressbar"
                    aria-label="Invoice usage this month"
                    aria-valuenow={usage.used}
                    aria-valuemin={0}
                    aria-valuemax={usage.limit ?? 5}
                  />
                </div>
                <p className="text-xs text-[#6B7280] mt-1">Resets on {resetsLabel}</p>
              </div>

              <div className="mt-6 border-t border-[#E5E7EB] pt-6">
                <h3 className="text-sm font-semibold text-[#111111] mb-3">Upgrade to Pro</h3>
                <p className="text-sm text-[#6B7280] mb-3">
                  {PRO_PRICE_LABEL} — unlimited invoices per month.
                </p>
                {canManageBilling ? <UpgradeToProButton orgSlug={orgSlug} /> : <span className="text-sm text-[#6B7280]">Upgrade unavailable in this workspace.</span>}
              </div>
            </>
          ) : (
            <>
              <p className="text-sm text-[#6B7280]">Pro plan active — unlimited invoices per month.</p>
              {orgRecord.currentPeriodEnd && (
                <p className="text-sm text-[#6B7280] mt-1">Renews on {formatDate(orgRecord.currentPeriodEnd)}.</p>
              )}
              {isCancelAtPeriodEnd && (
                <div className="mt-3 rounded-xl border border-[#D97706]/30 bg-[#D97706]/10 text-[#9A3412] p-3 text-sm">
                  Your subscription ends on {formatDate(orgRecord.currentPeriodEnd ?? new Date())}. You keep Pro until
                  then.
                </div>
              )}
              {isPastDue && (
                <div className="mt-3 rounded-xl border border-[#D97706]/30 bg-[#D97706]/10 text-[#9A3412] p-3 text-sm">
                  Payment failed. Update your payment method to keep Pro.
                </div>
              )}
              <p className="text-sm text-[#6B7280] mt-1">Invoices created this month: {usage.used}</p>
              {!orgRecord.isDemo && canManageBilling && <ManagePortalButton orgSlug={orgSlug} />}
            </>
          )}
        </div>

        {stripeConfigured && (
          <div className="rounded-xl border border-[#E5E7EB] bg-[#F3F4F6] p-3 text-sm mt-6">
            <p className="font-medium text-[#111111] mb-1">Test mode</p>
            <p>Use card <code className="font-mono">4242 4242 4242 4242</code> (any future expiry, any CVC, any postcode) to complete test checkout.</p>
          </div>
        )}
      </div>
    </div>
  );
}
