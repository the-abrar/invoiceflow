// src/app/dashboard/[orgSlug]/loading.tsx
// Skeleton for the Overview page: KPI cards and a chart placeholder that
// match the final layout dimensions so there is no layout shift.
import { Skeleton } from "@/components/Skeleton";

export default function OrgLoading() {
  return (
    <div className="bg-background min-h-screen">
      <div className="px-4 py-6">
        <Skeleton className="h-8 w-48 mb-6" />
        {/* KPI card skeletons: 1 col mobile, 3 cols lg */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 mb-8">
          {[1, 2, 3].map((i) => (
            <div key={i} className="bg-card p-6 rounded-2xl border border-border shadow-sm h-48">
              <Skeleton className="h-4 w-24 mb-2" />
              <Skeleton className="h-10 w-32 mt-1" />
              <Skeleton className="h-4 w-48 mt-2" />
            </div>
          ))}
        </div>
        {/* Chart card skeleton */}
        <div className="bg-gradient-to-br from-sage-dark to-sage-light rounded-3xl p-6 mb-8">
          <Skeleton className="h-4 w-24 mb-2" />
          <Skeleton className="h-4 w-40 mb-4" />
          <Skeleton className="h-64 w-full min-w-0" />
        </div>
        {/* Counts row skeletons */}
        <div className="grid grid-cols-1 md:grid-cols-4 gap-6 mb-8">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="bg-card p-6 rounded-2xl border border-border shadow-sm h-32">
              <Skeleton className="h-4 w-20 mb-2" />
              <Skeleton className="h-6 w-16 mt-1" />
              <Skeleton className="h-4 w-32 mt-2" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
