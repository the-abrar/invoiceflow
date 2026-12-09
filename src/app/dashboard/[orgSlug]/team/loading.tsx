// src/app/dashboard/[orgSlug]/team/loading.tsx
import { Skeleton } from "@/components/Skeleton";

export default function TeamLoading() {
  return (
    <div className="bg-background min-h-screen">
      <div className="px-4 py-6">
        <Skeleton className="h-8 w-48 mb-6" />
        <div className="bg-card p-6 rounded-2xl border border-border shadow-sm">
          <ul className="space-y-3">
            {[1, 2, 3].map((i) => (
              <li key={i} className="flex items-center gap-3">
                <Skeleton className="h-8 w-8 rounded-full" />
                <div className="space-y-1">
                  <Skeleton className="h-4 w-1/2" />
                  <Skeleton className="h-3 w-1/3" />
                </div>
                <Skeleton className="h-4 w-20" />
              </li>
            ))}
          </ul>
        </div>
        <div className="mt-6 bg-card p-6 rounded-2xl border border-border shadow-sm">
          <Skeleton className="h-10 w-1/3 mb-4" />
          <Skeleton className="h-10 w-full mb-4" />
          <Skeleton className="h-10 w-full" />
        </div>
      </div>
    </div>
  );
}
