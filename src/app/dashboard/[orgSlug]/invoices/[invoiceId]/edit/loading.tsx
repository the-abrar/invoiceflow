// src/app/dashboard/[orgSlug]/invoices/[invoiceId]/edit/loading.tsx
import { Skeleton } from "@/components/Skeleton";

export default function EditInvoiceLoading() {
  return (
    <div className="bg-slate-50 min-h-screen">
      <div className="px-4 py-6">
        <Skeleton className="h-8 w-48 mb-6" />
        <div className="bg-white p-6 rounded-lg border border-gray-100 shadow-sm max-w-2xl">
          <Skeleton className="h-20 w-full mb-4" />
          <Skeleton className="h-10 w-full mb-4" />
          <Skeleton className="h-10 w-1/2 mb-4" />
          <Skeleton className="h-10 w-1/3 mb-4" />
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-10 w-1/2 mt-4" />
        </div>
      </div>
    </div>
  );
}
