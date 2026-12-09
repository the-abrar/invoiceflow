"use client";

import {
  BarChart,
  Bar,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  TooltipPayload,
  XAxis,
  YAxis,
} from "recharts";
import { formatMoney, type Currency } from "@/lib/money";

interface MonthlyBalance {
  label: string;
  collected: number;
  outstanding: number;
}

interface NetBalanceCardProps {
  netCollected: number;
  currency: Currency;
  monthly: MonthlyBalance[];
}

const COLLECTED_COLOR = "#22C55E";
const OUTSTANDING_COLOR = "#E5E7EB";

function full(value: number, currency: Currency): string {
  return formatMoney(value, currency);
}

export function NetBalanceCard({ netCollected, currency, monthly }: NetBalanceCardProps) {
  return (
    <div className="rounded-xl border border-[#E5E7EB] bg-white shadow-[0_1px_2px_rgba(0,0,0,0.03)] p-5">
      <div className="flex items-center justify-between mb-4">
        <h3 className="text-sm font-semibold text-[#111111]">Balance and targets</h3>
        <span className="px-2 py-0.5 rounded text-[10px] font-bold border border-[#E5E7EB] text-[#6B7280]">
          Target: $150K
        </span>
      </div>

      <div className="flex items-baseline justify-between mb-5">
        <div>
          <p className="text-xs text-[#6B7280] uppercase tracking-wider mb-1">Net Collected</p>
          <p className="text-3xl font-bold text-[#111111] tabular-nums">{full(netCollected, currency)}</p>
        </div>
        <div className="text-right">
          <p className="text-xs text-[#6B7280]">of target</p>
          <p className="text-sm font-semibold text-[#111111] tabular-nums">
            {((netCollected / 15000000) * 100).toFixed(0)}%
          </p>
        </div>
      </div>

      <div className="h-48 w-full min-w-0">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={monthly} barSize={24} maxBarSize={40}>
            <CartesianGrid vertical={false} stroke="#F3F4F6" />
            <XAxis dataKey="label" tick={{ fill: "#6B7280", fontSize: 11 }} />
            <YAxis
              tickFormatter={(value: number) => full(value, currency)}
              domain={[0, "dataMax"]}
              tick={{ fill: "#6B7280", fontSize: 11 }}
              hide
            />
            <Tooltip
              content={({ active, payload, label }: { active: boolean; payload: TooltipPayload; label?: unknown }) => {
                if (!active || payload.length === 0) return null;
                const month = String(label ?? "");
                return (
                  <div className="bg-white border border-[#E5E7EB] shadow-lg rounded-lg p-3 min-w-[150px]">
                    <p className="text-xs font-medium text-[#6B7280] mb-1">{month}</p>
                    {payload.map((p: TooltipPayload[number]) => (
                      <div key={p.name} className="flex items-center gap-2 mb-1">
                        <span className="w-2 h-2 rounded-full" style={{ backgroundColor: p.color }} aria-hidden="true" />
                        <span className="text-xs text-[#6B7280] truncate w-[56px]">{p.name}</span>
                        <span className="ml-auto text-xs font-medium tabular-nums text-[#111111]">
                          {full(Number(p.value ?? 0), currency)}
                        </span>
                      </div>
                    ))}
                  </div>
                );
              }}
            />
            <Bar dataKey="collected" fill={COLLECTED_COLOR} radius={[4, 4, 0, 0]}>
              {monthly.map((_e, i) => (
                <Cell key={`c-${i}`} fill={COLLECTED_COLOR} fillOpacity={0.9} />
              ))}
            </Bar>
            <Bar dataKey="outstanding" fill={OUTSTANDING_COLOR} radius={[4, 4, 0, 0]}>
              {monthly.map((_e, i) => (
                <Cell key={`o-${i}`} fill={OUTSTANDING_COLOR} fillOpacity={0.9} />
              ))}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
