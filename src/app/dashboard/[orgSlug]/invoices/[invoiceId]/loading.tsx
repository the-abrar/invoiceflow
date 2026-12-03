// src/app/dashboard/[orgSlug]/invoices/[invoiceId]/loading.tsx
import { Skeleton } from "@/components/Skeleton";

export default function InvoiceLoading() {
  return (
    <div className="bg-slate-50 min-h-screen">
      <div className="px-4 py-6">
        <Skeleton className="h-8 w-48 mb-6" />
        <div className="bg-white p-6 rounded-lg border border-gray-100 shadow-sm max-w-2xl">
          <Skeleton className="h-10 w-full mb-4" />
          <Skeleton className="h-10 w-1/2 mb-4" />
          <Skeleton className="h-10 w-full mb-4" />
          <div className="min-w-0 overflow-x-auto">
            <table className="w-full text-sm">
              <tbody>
                {[1, 2, 3].map((i) => (
                  <tr key={i} className="border-b border-gray-100">
                    <td className="px-4 py-3">
                      <Skeleton className="h-4 w-3/4 mb-2" />
                      <Skeleton className="h-4 w-1/3" />
                    </td>
                    <td className="px-4 py-3 text-right">
                      <Skeleton className="h-4 w-16" />
                    </td>
                    <td className="px-4 py-3 text-right">
                      <Skeleton className="h-4 w-20" />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
