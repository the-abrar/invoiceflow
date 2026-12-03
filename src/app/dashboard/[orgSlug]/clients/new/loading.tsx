// src/app/dashboard/[orgSlug]/clients/new/loading.tsx
import { Skeleton } from "@/components/Skeleton";

export default function NewClientLoading() {
  return (
    <div className="bg-slate-50 min-h-screen">
      <div className="px-4 py-6 max-w-lg mx-auto">
        <Skeleton className="h-8 w-48 mb-6" />
        <div className="bg-white p-6 rounded-lg border border-gray-100 shadow-sm">
          <Skeleton className="h-10 w-full mb-4" />
          <Skeleton className="h-10 w-full mb-4" />
          <Skeleton className="h-10 w-1/2 mb-4" />
          <Skeleton className="h-10 w-full mb-4" />
          <Skeleton className="h-10 w-full" />
        </div>
      </div>
    </div>
  );
}
