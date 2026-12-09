import Link from "next/link";

export default function InvoiceNotFound({ params }: { params: { orgSlug: string } }) {
  return (
    <div className="min-h-screen bg-background flex items-center justify-center p-4">
      <div className="bg-card p-8 rounded-2xl shadow-sm border border-border max-w-md w-full text-center">
        <h2 className="font-display text-lg font-bold tracking-tight text-charcoal mb-2">Invoice not found</h2>
        <p className="text-foreground/50 text-sm mb-6">
          This invoice doesn&apos;t exist or doesn&apos;t belong to your organization.
        </p>
        <Link
          href={`/dashboard/${params.orgSlug}/invoices`}
          className="inline-flex items-center text-sm text-sage hover:underline transition-transform duration-100 active:scale-[0.98]"
        >
          <span className="mr-2">←</span> Back to invoices
        </Link>
      </div>
    </div>
  );
}
