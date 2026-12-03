// src/app/dashboard/[orgSlug]/loading.tsx
// Skeleton for the Overview page: KPI cards and a chart placeholder that
// match the final layout dimensions so there is no layout shift.
export default function OrgLoading() {
  return (
    <div className="bg-slate-50 min-h-screen">
      <div className="px-4 py-6">
        <div className="h-8 w-48 bg-gray-200 rounded mb-6" />
        {/* KPI card skeletons: 1 col mobile, 3 cols lg */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 mb-6">
          {[1, 2, 3].map((i) => (
            <div key={i} className="bg-white p-5 rounded-lg border border-gray-100 shadow-sm h-32">
              <div className="h-4 w-24 bg-gray-200 rounded mb-2" />
              <div className="h-8 w-32 bg-gray-200 rounded mt-1" />
              <div className="h-4 w-48 bg-gray-100 rounded mt-2" />
            </div>
          ))}
        </div>
        {/* Chart card skeleton */}
        <div className="bg-white rounded-lg border border-gray-100 shadow-sm p-6 mb-6">
          <div className="h-4 w-24 bg-gray-200 rounded mb-2" />
          <div className="h-4 w-40 bg-gray-200 rounded mb-4" />
          <div className="h-64 w-full min-w-0 bg-gray-100 rounded" />
        </div>
        {/* Counts row skeletons */}
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4 mb-6">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="bg-white p-5 rounded-lg border border-gray-100 shadow-sm h-24">
              <div className="h-4 w-20 bg-gray-200 rounded mb-2" />
              <div className="h-6 w-16 bg-gray-200 rounded mt-1" />
              <div className="h-4 w-32 bg-gray-100 rounded mt-2" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
