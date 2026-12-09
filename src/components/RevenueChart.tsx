"use client";

// src/components/RevenueChart.tsx
// Crisp multi-series analytics chart for the dashboard Overview bento grid.
//
// Series:
//   - Paid Revenue (#22C55E) — solid 2px line with subtle gradient fill
//   - Pending Invoices (#111111) — solid 2px line
//   - Overdue / Expenses (#9CA3AF) — solid 1.5px line
//
// All amounts are integer minor units in a single currency; the caller filters
// rows by the selected currency before aggregating, so currencies are never mixed.

import { useEffect, useState } from "react";
import {
  BarChart,
  Bar,
  CartesianGrid,
  Cell,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip,
  TooltipPayload,
  XAxis,
  YAxis,
} from "recharts";
import { formatMoney, type Currency } from "@/lib/money";

interface MonthlyAggregate {
  key: string;
  label: string;
  paid: number;
  pending: number;
  overdue: number;
}

interface RevenueChartProps {
  data: MonthlyAggregate[];
  currency: Currency;
}

const CURRENCY_SYMBOLS: Record<string, string> = { GBP: "£", USD: "$", EUR: "€" };
const BAR_COLOR = "#22C55E";
const PAID_COLOR = "#22C55E";
const PENDING_COLOR = "#111111";
const OVERDUE_COLOR = "#9CA3AF";

// Compact tick formatting from minor units (display only).
function formatCompact(minor: number, currency: Currency): string {
  const symbol = CURRENCY_SYMBOLS[currency] ?? currency;
  const abs = Math.abs(minor);
  let value = abs / 100;
  let suffix = "";
  if (value >= 1_000_000) {
    value /= 1_000_000;
    suffix = "M";
  } else if (value >= 1_000) {
    value /= 1_000;
    suffix = "k";
  }
  const sign = minor < 0 ? "-" : "";
  const decimals = suffix ? 1 : 2;
  const num = value.toLocaleString("en-GB", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
  return `${sign}${symbol}${num}${suffix}`;
}

function compact(value: number, currency: Currency): string {
  return formatCompact(value, currency);
}

function full(value: number, currency: Currency): string {
  return formatMoney(value, currency);
}

// ---------- icons (inline SVG, no extra dependency) ----------

function BarChartIcon({ className }: { className?: string }) {
  return (
    <svg
      className={className}
      fill="none"
      stroke="currentColor"
      viewBox="0 0 24 24"
      aria-hidden="true"
    >
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z" />
    </svg>
  );
}

function LineChartIcon({ className }: { className?: string }) {
  return (
    <svg
      className={className}
      fill="none"
      stroke="currentColor"
      viewBox="0 0 24 24"
      aria-hidden="true"
    >
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z" />
    </svg>
  );
}

// ---------- tooltips (crisp white floating) ----------

interface BarTooltipProps {
  active: boolean;
  payload: TooltipPayload;
  label: unknown;
  currency: Currency;
}

function BarTooltip({ active, payload, label, currency }: BarTooltipProps) {
  if (!active || payload.length === 0) return null;
  const value = Number((payload[0] as { value?: unknown })?.value ?? 0);
  const month = String(label ?? "");
  return (
    <div className="bg-white border border-[#E5E7EB] shadow-lg rounded-lg p-3 min-w-[150px]">
      <p className="text-xs font-medium text-[#6B7280] mb-1">{month}</p>
      <div className="flex items-baseline gap-1">
        <span className="font-display text-xl font-bold text-[#111111]">{full(value, currency)}</span>
        <span className="text-xs text-[#6B7280]">invoiced</span>
      </div>
    </div>
  );
}

interface TrendTooltipProps {
  active: boolean;
  payload: TooltipPayload;
  label: unknown;
  currency: Currency;
}

function TrendTooltip({ active, payload, label, currency }: TrendTooltipProps) {
  if (!active || payload.length === 0) return null;
  const month = String(label ?? "");
  const rows = payload
    .filter((p) => p.value != null)
    .map((p) => ({ name: String(p.name ?? ""), value: Number(p.value ?? 0), color: p.color ?? "#9CA3AF" }));

  return (
    <div className="bg-white border border-[#E5E7EB] shadow-lg rounded-lg p-3 min-w-[170px]">
      <p className="text-xs font-medium text-[#6B7280] mb-2">{month}</p>
      {rows.map((row) => (
        <div key={row.name} className="flex items-center gap-2 mb-1.5">
          <span
            className="w-2 h-2 rounded-full"
            style={{ backgroundColor: row.color }}
            aria-hidden="true"
          />
          <span className="text-xs text-[#6B7280] truncate w-[56px]">{row.name}</span>
          <span className="ml-auto text-xs font-medium tabular-nums text-[#111111]">
            {full(row.value, currency)}
          </span>
        </div>
      ))}
    </div>
  );
}

// ---------- segmented switcher ----------

interface SwitcherProps {
  mode: "bar" | "trend";
  setMode: (m: "bar" | "trend") => void;
}

function Switcher({ mode, setMode }: SwitcherProps) {
  return (
    <div className="inline-flex items-center p-1 bg-[#F3F4F6] rounded-xl border border-[#E5E7EB]">
      <button
        onClick={() => setMode("bar")}
        className={`px-3 py-1.5 rounded-lg text-sm font-medium transition-all ${
          mode === "bar"
            ? "bg-white text-[#111111] shadow-xs border border-[#E5E7EB]"
            : "text-[#6B7280] hover:text-[#111111] hover:bg-white"
        }`}
      >
        <BarChartIcon className="w-3.5 h-3.5 mr-1.5" />
        Line View
      </button>
      <button
        onClick={() => setMode("trend")}
        className={`px-3 py-1.5 rounded-lg text-sm font-medium transition-all ${
          mode === "trend"
            ? "bg-white text-[#111111] shadow-xs border border-[#E5E7EB]"
            : "text-[#6B7280] hover:text-[#111111] hover:bg-white"
        }`}
      >
        <LineChartIcon className="w-3.5 h-3.5 mr-1.5" />
        Bar View
      </button>
    </div>
  );
}

// ---------- legend pills ----------

type Series = "paid" | "pending" | "overdue";

const SERIES: { id: Series; name: string; color: string }[] = [
  { id: "paid", name: "Paid Revenue", color: PAID_COLOR },
  { id: "pending", name: "Pending", color: PENDING_COLOR },
  { id: "overdue", name: "Overdue", color: OVERDUE_COLOR },
];

interface LegendProps {
  active: Set<Series>;
  toggle: (id: Series) => void;
}

function Legend({ active, toggle }: LegendProps) {
  return (
    <div className="flex gap-2">
      {SERIES.map((s) => {
        const on = active.has(s.id);
        return (
          <button
            key={s.id}
            onClick={() => toggle(s.id)}
            className={`px-2.5 py-1 rounded-lg text-xs font-medium transition-all border ${
              on
                ? "bg-[#111111] text-white border-[#111111]"
                : "bg-white text-[#6B7280] border-[#E5E7EB] hover:bg-[#F3F4F6] hover:text-[#111111]"
            }`}
          >
            <span className={`w-1.5 h-1.5 rounded-full mr-1.5 ${on ? "text-white" : s.color}`}>
              ●
            </span>
            {s.name}
          </button>
        );
      })}
    </div>
  );
}

export function RevenueChart({ data, currency }: RevenueChartProps) {
  const [mounted, setMounted] = useState(false);
  const [mode, setMode] = useState<"bar" | "trend">("trend");
  const [comparePrevious, setComparePrevious] = useState(false);
  const [activeSeries, setActiveSeries] = useState<Set<Series>>(new Set(["paid", "pending", "overdue"]));

  useEffect(() => {
    setMounted(true);
  }, []);

  if (!mounted) {
    return <div className="h-72 w-full min-w-0" />;
  }

  const totalPaid = data.reduce((sum, d) => sum + d.paid, 0);
  const last = data[data.length - 1];
  const prev = data[data.length - 2];
  const deltaPct = prev && prev.paid > 0 ? ((last.paid - prev.paid) / prev.paid) * 100 : 0;
  const deltaSign = deltaPct >= 0 ? "+" : "-";

  const toggleSeries = (id: Series) => {
    setActiveSeries((cur) => {
      const next = new Set(cur);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      if (next.size === 0) next.add(id);
      return next;
    });
  };

  return (
    <div
      role="img"
      aria-label={`Revenue over the last 12 months in ${currency}. Total paid ${formatMoney(totalPaid, currency)}.`}
      className="w-full min-w-0"
    >
      <div className="rounded-xl border border-[#E5E7EB] bg-white shadow-[0_1px_2px_rgba(0,0,0,0.03)] p-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 mb-4">
          <div>
            <h2 className="text-sm font-semibold text-[#111111] mb-1">Revenue and cashflow</h2>
            <p className="text-xs text-[#6B7280]">Paid, pending and overdue by month, {currency}</p>
          </div>
          <div className="flex items-end gap-3">
            <Switcher mode={mode} setMode={setMode} />
            <label className="inline-flex items-center gap-1.5 cursor-pointer select-none text-xs text-[#6B7280]">
              <input
                type="checkbox"
                checked={comparePrevious}
                onChange={() => setComparePrevious((c) => !c)}
                className="rounded border-[#E5E7EB] text-[#22C55E] focus:ring-[#22C55E]"
              />
              vs. previous period
            </label>
          </div>
        </div>

        {/* Bar chart view */}
        {mode === "bar" && (
          <div className="h-72 w-full min-w-0">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data} barSize={28}>
                <CartesianGrid vertical={false} stroke="#F3F4F6" />
                <XAxis dataKey="label" tick={{ fill: "#6B7280", fontSize: 11 }} />
                <YAxis
                  tickFormatter={(value: number) => compact(value, currency)}
                  domain={[0, "dataMax"]}
                  tick={{ fill: "#6B7280", fontSize: 11 }}
                />
                <Tooltip
                  cursor={{ stroke: "#111111", strokeDasharray: "3 3", strokeWidth: 1 }}
                  content={({ active, payload, label }) => (
                    <BarTooltip active={active} payload={payload} label={label} currency={currency} />
                  )}
                />
                <Bar dataKey="paid" fill={BAR_COLOR} radius={[6, 6, 0, 0]}>
                  {data.map((_entry, index) => (
                    <Cell key={`cell-${index}`} fill={BAR_COLOR} fillOpacity={0.9} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}

        {/* Trend line view */}
        {mode === "trend" && (
          <div className="h-[300px] w-full min-w-0 flex flex-col">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={data} margin={{ top: 16, right: 20, bottom: 30, left: 36 }}>
                <CartesianGrid vertical={false} stroke="#F3F4F6" />
                <XAxis dataKey="label" tick={{ fill: "#6B7280", fontSize: 11 }} />
                <YAxis
                  tickFormatter={(value: number) => compact(value, currency)}
                  domain={[0, "dataMax"]}
                  tick={{ fill: "#6B7280", fontSize: 11 }}
                />
                <Tooltip
                  cursor={{ stroke: "#111111", strokeDasharray: "3 3", strokeWidth: 1 }}
                  content={({ active, payload, label }) => (
                    <TrendTooltip active={active} payload={payload} label={label} currency={currency} />
                  )}
                />
                {activeSeries.has("paid") && (
                  <Line
                    type="natural"
                    dataKey="paid"
                    stroke={PAID_COLOR}
                    strokeWidth={2}
                    dot={false}
                    activeDot={{ r: 4, strokeWidth: 2, stroke: "#ffffff", fill: PAID_COLOR }}
                    fill={PAID_COLOR}
                    fillOpacity={0.08}
                  />
                )}
                {activeSeries.has("pending") && (
                  <Line
                    type="natural"
                    dataKey="pending"
                    stroke={PENDING_COLOR}
                    strokeWidth={2}
                    dot={false}
                    activeDot={{ r: 4, strokeWidth: 2, stroke: "#ffffff", fill: PENDING_COLOR }}
                  />
                )}
                {activeSeries.has("overdue") && (
                  <Line
                    type="natural"
                    dataKey="overdue"
                    stroke={OVERDUE_COLOR}
                    strokeWidth={1.5}
                    strokeDasharray="4 4"
                    dot={false}
                    activeDot={{ r: 4, strokeWidth: 2, stroke: "#ffffff", fill: OVERDUE_COLOR }}
                  />
                )}
              </ComposedChart>
            </ResponsiveContainer>
            <div className="flex items-center justify-between gap-3 mt-3">
              <Legend active={activeSeries} toggle={toggleSeries} />
              <div
                className={`text-xs font-medium px-2.5 py-1 rounded-lg border ${
                  deltaPct >= 0
                    ? "bg-[#DCFCE7] text-[#166534] border-[#86EFAC]"
                    : "bg-[#FEE2E2] text-[#991B1B] border-[#FCA5A5]"
                }`}
              >
                Paid {deltaSign}{Math.abs(deltaPct).toFixed(1)}% vs last month
              </div>
            </div>
          </div>
        )}

        <table className="sr-only" aria-label={`Revenue by month (${currency})`}>
          <caption>Revenue by month ({currency})</caption>
          <thead>
            <tr>
              <th>Month</th>
              <th>Paid</th>
              <th>Pending</th>
              <th>Overdue</th>
            </tr>
          </thead>
          <tbody>
            {data.map((d) => (
              <tr key={d.key}>
                <td>{d.label}</td>
                <td>{full(d.paid, currency)}</td>
                <td>{full(d.pending, currency)}</td>
                <td>{full(d.overdue, currency)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export type { MonthlyAggregate };
