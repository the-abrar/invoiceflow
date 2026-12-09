// src/app/dashboard/[orgSlug]/invoices/loading.tsx
import { Skeleton } from "@/components/Skeleton";

export default function InvoicesLoading() {
  return (
    <div className="min-h-screen bg-background flex items-center justify-center">
      <div className="bg-card p-8 rounded-2xl border border-border w-96">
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
