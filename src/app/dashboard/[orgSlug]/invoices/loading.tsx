// src/app/dashboard/[orgSlug]/invoices/loading.tsx
import { Skeleton } from "@/components/Skeleton";

export default function InvoicesLoading() {
  return (
    <div className="min-h-screen bg-slate-50 flex items-center justify-center">
      <div className="bg-white p-8 rounded-lg border border-gray-100 w-96">
        <Skeleton className="h-4 w-full mb-4" />
        <Skeleton className="h-4 w-3/4 mb-4" />
        <Skeleton className="h-4 w-1/2" />
        <div className="mt-8 space-y-3">
          <Skeleton className="h-16 w-full rounded flex items-center px-4 gap-3" />
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-4 w-2/3" />
        </div>
      </div>
    </div>
  );
}
