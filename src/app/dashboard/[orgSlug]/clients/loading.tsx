// src/app/dashboard/[orgSlug]/clients/loading.tsx
import { Skeleton } from "@/components/Skeleton";

export default function ClientsLoading() {
  return (
    <div className="bg-slate-50 min-h-screen">
      <div className="max-w-6xl mx-auto p-6">
        <div className="bg-white p-6 rounded-lg border border-gray-100 shadow-sm">
          <table className="w-full text-sm">
            <thead>
              <tr className="bg-gray-50 border-b border-gray-200">
                {["Name", "Email", "Phone", "Invoices", "Created", "Actions"].map((label) => (
                  <th key={label} scope="col" className="px-4 py-3">
                    <Skeleton className="h-4 w-20" aria-label={label} />
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {[1, 2, 3].map((row) => (
                <tr key={row} className="bg-white border-b border-gray-100">
                  <td className="px-4 py-3">
                    <Skeleton className="h-4 w-3/4 mb-3" />
                    <Skeleton className="h-4 w-1/2" />
                  </td>
                  <td className="px-4 py-3">
                    <Skeleton className="h-4 w-full mb-3" />
                    <Skeleton className="h-4 w-2/3" />
                  </td>
                  <td className="px-4 py-3">
                    <Skeleton className="h-4 w-1/2" />
                  </td>
                  <td className="px-4 py-3">
                    <Skeleton className="h-4 w-1/3" />
                  </td>
                  <td className="px-4 py-3">
                    <Skeleton className="h-4 w-1/3" />
                  </td>
                  <td className="px-4 py-3">
                    <Skeleton className="h-4 w-1/3" />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
