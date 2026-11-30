import Link from "next/link";

export default function InvoiceNotFound({ params }: { params: { orgSlug: string } }) {
  return (
    <div className="min-h-screen bg-gray-50 flex items-center justify-center p-4">
      <div className="bg-white p-8 rounded-lg shadow-sm border border-gray-100 max-w-md w-full text-center">
        <h2 className="text-lg font-bold text-gray-800 mb-2">Invoice not found</h2>
        <p className="text-gray-500 text-sm mb-6">
          This invoice doesn&apos;t exist or doesn&apos;t belong to your organization.
        </p>
        <Link
          href={`/dashboard/${params.orgSlug}/invoices`}
          className="inline-flex items-center text-sm text-blue-600 hover:underline"
        >
          <span className="mr-2">←</span> Back to invoices
        </Link>
      </div>
    </div>
  );
}
