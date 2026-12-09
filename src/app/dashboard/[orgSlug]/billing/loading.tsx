// src/app/dashboard/[orgSlug]/billing/loading.tsx
import { Skeleton } from "@/components/Skeleton";

export default function BillingLoading() {
  return (
    <div className="bg-background min-h-screen">
      <div className="px-4 py-6 max-w-2xl mx-auto">
        <Skeleton className="h-8 w-48 mb-6" />
        <div className="bg-card p-6 rounded-2xl border border-border shadow-sm">
          <Skeleton className="h-10 w-1/3 mb-4" />
          <Skeleton className="h-4 w-full mb-2" />
          <Skeleton className="h-2 w-full rounded-full mb-4" />
          <Skeleton className="h-10 w-full mb-4" />
          <Skeleton className="h-10 w-full" />
        </div>
      </div>
    </div>
  );
}
