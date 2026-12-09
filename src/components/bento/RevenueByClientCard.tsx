import { formatMoney, type Currency } from "@/lib/money";

interface ClientBreakdown {
  name: string;
  amount: number;
  share: number;
}

interface RevenueByClientCardProps {
  clients: ClientBreakdown[];
  currency: Currency;
}

const SEGMENT_COLORS = ["#16A34A", "#22C55E", "#4ADE80", "#111111", "#6B7280", "#D1D5DB"];

export function RevenueByClientCard({ clients, currency }: RevenueByClientCardProps) {
  const total = clients.reduce((sum, c) => sum + c.amount, 0);
  const totalAmount = total > 0 ? total : 1;

  return (
    <div className="rounded-xl border border-[#E5E7EB] bg-white shadow-[0_1px_2px_rgba(0,0,0,0.03)] p-5">
      <h3 className="text-sm font-semibold text-[#111111] mb-4">Top clients by revenue</h3>

      <div className="h-8 rounded-xl overflow-hidden border border-[#E5E7EB] mb-5 bg-[#F3F4F6]">
        {clients.map((c, i) => {
          const width = total > 0 ? (c.amount / totalAmount) * 100 : 0;
          return width > 0.5 ? (
            <div
              key={i}
              className="h-full"
              style={{ backgroundColor: SEGMENT_COLORS[i % SEGMENT_COLORS.length], width: `${width}%` }}
              aria-hidden="true"
            />
          ) : null;
        })}
        {clients.length === 0 && <div className="h-full w-full bg-[#E5E7EB]" />}
      </div>

      <div className="space-y-2">
        {clients.map((c, i) => {
          const share = totalAmount > 0 ? (c.amount / totalAmount) * 100 : 0;
          return (
            <div key={i} className="flex items-center gap-2.5">
              <span
                className="w-2 h-2 rounded-sm"
                style={{ backgroundColor: SEGMENT_COLORS[i % SEGMENT_COLORS.length] }}
                aria-hidden="true"
              />
              <span className="text-sm text-[#111111] font-medium truncate w-[96px]">{c.name}</span>
              <span className="ml-auto text-xs font-medium tabular-nums text-[#111111]">
                {formatMoney(c.amount, currency)}
              </span>
              <span className="text-xs text-[#6B7280] tabular-nums">{share.toFixed(0)}%</span>
            </div>
          );
        })}
        {clients.length === 0 && (
          <div className="text-xs text-[#6B7280] text-center py-2">No client revenue yet.</div>
        )}
      </div>
    </div>
  );
}
