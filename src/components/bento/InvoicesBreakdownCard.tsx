import Link from "next/link";
import { formatMoney, type Currency } from "@/lib/money";

interface InvoicesBreakdownCardProps {
  orgSlug: string;
  paid: number;
  pending: number;
  overdue: number;
  currency: Currency;
}

export function InvoicesBreakdownCard({ orgSlug, paid, pending, overdue, currency }: InvoicesBreakdownCardProps) {
  const total = paid + pending + overdue;
  const paidPct = total > 0 ? (paid / total) * 100 : 0;
  const pendingPct = total > 0 ? (pending / total) * 100 : 0;
  const overduePct = total > 0 ? (overdue / total) * 100 : 0;

  return (
    <div className="rounded-xl border border-[#E5E7EB] bg-white shadow-[0_1px_2px_rgba(0,0,0,0.03)] p-5">
      <div className="flex items-center justify-between mb-4">
        <h3 className="text-sm font-semibold text-[#111111]">Invoices</h3>
        <Link
          href={`/dashboard/${orgSlug}/invoices`}
          className="text-[#6B7280] text-xs hover:text-[#111111] hover:underline"
        >
          View all →
        </Link>
      </div>

      <div className="grid grid-cols-3 gap-3 mb-5">
        <div className="px-2">
          <p className="text-xs text-[#6B7280] uppercase tracking-wider mb-1">Paid</p>
          <p className="text-2xl font-semibold text-[#111111] tabular-nums">{formatMoney(paid, currency)}</p>
        </div>
        <div className="px-2">
          <p className="text-xs text-[#6B7280] uppercase tracking-wider mb-1">Pending / Sent</p>
          <p className="text-2xl font-semibold text-[#111111] tabular-nums">{formatMoney(pending, currency)}</p>
        </div>
        <div className="px-2">
          <p className="text-xs text-[#6B7280] uppercase tracking-wider mb-1">Overdue / Unpaid</p>
          <p className="text-2xl font-semibold text-[#111111] tabular-nums">{formatMoney(overdue, currency)}</p>
        </div>
      </div>

      <div className="flex h-4 rounded overflow-hidden border border-[#E5E7EB] bg-[#F3F4F6]">
        {total > 0 ? (
          <>
            <div className={`bg-[#22C55E] h-full w-[${paidPct.toFixed(1)}%]`} />
            <div className={`bg-[#111111] h-full w-[${pendingPct.toFixed(1)}%]`} />
            <div className={`bg-[#E5E7EB] h-full w-[${overduePct.toFixed(1)}%] border-l border-[#111111]`} />
          </>
        ) : (
          <div className="bg-[#E5E7EB] h-full w-full" />
        )}
      </div>

      <div className="flex justify-between text-[10px] mt-2">
        <span className="text-[#22C55E] font-medium">{paidPct.toFixed(1)}% Paid</span>
        <span className="text-[#111111] font-medium">{pendingPct.toFixed(1)}% Pending</span>
        <span className="text-[#6B7280] font-medium">{overduePct.toFixed(1)}% Overdue</span>
      </div>
    </div>
  );
}
