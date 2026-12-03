import { requirePermission } from "@/lib/tenant";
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
  const guard = await requirePermission(orgSlug, "billing:manage");
  if (!guard.ok) {
    return <Forbidden orgSlug={orgSlug} />;
  }

  const { checkout } = await searchParams;
  const flash = checkoutParam(checkout);

  const orgId = guard.org.id;
  const org = await db.organization.findUnique({
    where: { id: orgId },
    select: {
      plan: true,
      stripeCustomerId: true,
      stripeSubscriptionStatus: true,
      currentPeriodEnd: true,
      cancelAtPeriodEnd: true,
    },
  });
  if (!org) {
    return <Forbidden orgSlug={orgSlug} />;
  }

  const plan = org.plan as "FREE" | "PRO";
  const isTestKey = process.env.STRIPE_SECRET_KEY?.startsWith("sk_test_") ?? false;

  const usage = await getUsage({ orgId, plan });
  const isFree = plan === "FREE";
  const pct = isFree && usage.limit ? Math.min(100, Math.round((usage.used / usage.limit) * 100)) : 0;

  const monthNames = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const resetsOn = new Date(usage.resetsOn);
  const resetsLabel = `${resetsOn.getUTCDate()} ${monthNames[resetsOn.getUTCMonth()]} ${resetsOn.getUTCFullYear()}`;

  const isPastDue = org.stripeSubscriptionStatus === "past_due";
  const isCancelAtPeriodEnd = org.cancelAtPeriodEnd === true;

  return (
    <div className="bg-slate-50 min-h-screen">
      <PageHeader title="Billing" subtitle="Subscription and invoices" />

      {flash === "success" && (
        <div className="max-w-2xl mb-6 bg-blue-50 border border-blue-200 text-blue-800 rounded-md p-3 text-sm">
          <p>Thanks! Your plan updates in a few seconds once Stripe confirms.</p>
          <CheckoutStatusPoller plan={plan} />
          <Link
            href={`/dashboard/${orgSlug}/billing`}
            className="mt-2 inline-flex items-center gap-1 text-blue-600 text-sm hover:underline"
          >
            <span>↻</span> Refresh
          </Link>
        </div>
      )}

      {flash === "cancelled" && (
        <div className="max-w-2xl mb-6 bg-amber-50 border border-amber-200 text-amber-800 rounded-md p-3 text-sm">
          Checkout was cancelled. No changes were made to your plan.
        </div>
      )}

      <div className="max-w-2xl">
        <div className="bg-white p-6 rounded-lg border border-gray-100 shadow-sm mb-6">
          <h2 className="text-sm font-semibold text-gray-700 mb-3">Current plan</h2>
          <div className="flex items-center gap-3 mb-4">
            <span className={`px-2.5 py-0.5 rounded text-xs font-medium ${
              isFree ? "bg-blue-100 text-blue-700" : "bg-green-100 text-green-700"
            }`}>
              {plan}
            </span>
            <span className="text-sm text-gray-500">Organization plan</span>
          </div>

          {isFree ? (
            <>
              <div className="mb-4">
                <div className="flex justify-between text-sm mb-1">
                  <span className="text-gray-600">Invoices this month</span>
                  <span className="font-medium">{usage.used} of {usage.limit}</span>
                </div>
                <div className="w-full bg-gray-200 rounded-full h-2">
                    <div
                      className="bg-blue-600 h-2 rounded-full"
                      style={{ width: `${pct}%` }}
                      role="progressbar"
                      aria-label="Invoice usage this month"
                      aria-valuenow={usage.used}
                      aria-valuemin={0}
                      aria-valuemax={usage.limit ?? 5}
                    />
                </div>
                <p className="text-xs text-gray-500 mt-1">Resets on {resetsLabel}</p>
              </div>

              <div className="mt-6 border-t pt-6">
                <h3 className="text-sm font-semibold text-gray-700 mb-3">Upgrade to Pro</h3>
                <p className="text-sm text-gray-600 mb-3">
                  {PRO_PRICE_LABEL} — unlimited invoices per month.
                </p>
                <UpgradeToProButton orgSlug={orgSlug} />
              </div>
            </>
          ) : (
            <>
              <p className="text-sm text-gray-600">Pro plan active — unlimited invoices per month.</p>
              {org.currentPeriodEnd && (
                <p className="text-sm text-gray-500 mt-1">Renews on {formatDate(org.currentPeriodEnd)}.</p>
              )}
              {isCancelAtPeriodEnd && (
                <div className="mt-3 bg-amber-50 border border-amber-200 text-amber-800 rounded-md p-3 text-sm">
                  Your subscription ends on {formatDate(org.currentPeriodEnd ?? new Date())}. You keep Pro until
                  then.
                </div>
              )}
              {isPastDue && (
                <div className="mt-3 bg-amber-50 border border-amber-200 text-amber-800 rounded-md p-3 text-sm">
                  Payment failed. Update your payment method to keep Pro.
                </div>
              )}
              <p className="text-sm text-gray-500 mt-1">Invoices created this month: {usage.used}</p>
              <ManagePortalButton orgSlug={orgSlug} />
            </>
          )}
        </div>

        {isTestKey && (
          <div className="bg-amber-50 border border-amber-200 text-amber-800 rounded-md p-3 text-sm mt-6">
            <p className="font-medium mb-1">Test mode</p>
            <p>Use card <code className="font-mono">4242 4242 4242 4242</code> (any future expiry, any CVC, any postcode) to complete test checkout.</p>
          </div>
        )}
      </div>
    </div>
  );
}
