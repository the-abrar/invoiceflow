import Link from "next/link";

interface CollectionHealthCardProps {
  collectionRate: number;
  onTimePayment: number;
  totalInvoices: number;
  delta: string;
  sparklineValues: number[];
}

function bar(value: number, max: number): number {
  if (max <= 0) return 0;
  return Math.round((value / max) * 100);
}

export function CollectionHealthCard({
  collectionRate,
  onTimePayment,
  totalInvoices,
  delta,
  sparklineValues,
}: CollectionHealthCardProps) {
  const BAR_COUNT = 56;
  const paidBarCount = Math.round((Math.min(100, Math.max(0, collectionRate)) / 100) * BAR_COUNT);
  const sparkMax = Math.max(1, ...sparklineValues);

  return (
    <div className="rounded-xl border border-[#E5E7EB] bg-white shadow-[0_1px_2px_rgba(0,0,0,0.03)] p-5">
      <div className="flex items-center justify-between mb-4">
        <h3 className="text-sm font-semibold text-[#111111]">Collection Health</h3>
        <Link
          href="/invoices"
          className="text-[#6B7280] text-xs hover:text-[#111111] hover:underline"
          aria-label="View all invoices"
        >
          <span>…</span>
        </Link>
      </div>

      <div className="grid grid-cols-3 gap-3 mb-5">
        <div className="px-2">
          <p className="text-xs text-[#6B7280] uppercase tracking-wider mb-1">Collection Rate</p>
          <p className="text-2xl font-semibold text-[#111111] tabular-nums">{collectionRate}%</p>
        </div>
        <div className="px-2">
          <p className="text-xs text-[#6B7280] uppercase tracking-wider mb-1">On-Time Payment</p>
          <p className="text-2xl font-semibold text-[#111111] tabular-nums">{onTimePayment}%</p>
        </div>
        <div className="px-2">
          <p className="text-xs text-[#6B7280] uppercase tracking-wider mb-1">Total Invoices</p>
          <div className="flex items-baseline gap-1">
            <p className="text-2xl font-semibold text-[#111111] tabular-nums">{totalInvoices}</p>
            <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold border ${
              delta.startsWith("-") ? "bg-[#FEE2E2] text-[#991B1B] border-[#FCA5A5]" : "bg-[#DCFCE7] text-[#166534] border-[#86EFAC]"
            }`}>
              {delta}
            </span>
          </div>
        </div>
      </div>

      <div className="flex items-end gap-0.5 h-8">
        {Array.from({ length: BAR_COUNT }).map((_x, i) => (
          <div
            key={i}
            className={`w-px rounded-sm transition-opacity ${
              i < paidBarCount ? "bg-[#22C55E]" : "bg-[#E5E7EB] opacity-60"
            }`}
            style={{ height: `${40 + (i % 5) * 8}px` }}
            aria-hidden="true"
          />
        ))}
      </div>

      <div className="flex items-end gap-0.5 h-6 mt-3">
        {sparklineValues.map((v, i) => (
          <div
            key={i}
            className="w-px bg-[#22C55E]/60 rounded-sm"
            style={{ height: `${bar(v, sparkMax) * 0.9}px` }}
            aria-hidden="true"
          />
        ))}
      </div>
      <p className="text-[10px] text-[#6B7280] mt-1 text-right">Paid trend</p>
    </div>
  );
}
