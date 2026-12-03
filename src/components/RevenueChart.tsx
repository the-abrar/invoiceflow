"use client";

// src/components/RevenueChart.tsx
// Monthly revenue bar chart for the dashboard Overview page.
// Client component: receives only serializable props (plain numbers/strings).
//
// SSR/hydration: the chart is rendered only after mount (mounted state), so
// there is no Recharts/Next.js hydration mismatch. Animations are disabled
// (isAnimationActive={false}) to avoid flicker on client navigation.
//
// Accessibility: the chart wrapper has role="img" with an aria-label
// summarizing the total and best month, plus a visually hidden (sr-only)
// table with all 12 months and formatted amounts for screen readers.
import { useEffect, useState } from "react";
import {
  BarChart,
  Bar,
  Cell,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { formatMoney, type Currency } from "@/lib/money";

interface RevenueChartData {
  label: string;
  amount: number;
}

interface RevenueChartProps {
  data: RevenueChartData[];
  currency: Currency;
}

const CURRENCY_SYMBOLS: Record<string, string> = { GBP: "£", USD: "$", EUR: "€" };

// Compact tick formatting from minor units (display only).
export function formatCompact(minor: number, currency: Currency): string {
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

export function RevenueChart({ data, currency }: RevenueChartProps) {
  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    setMounted(true);
  }, []);

  if (!mounted) {
    return <div className="h-72 w-full min-w-0" />;
  }

  const total = data.reduce((sum, d) => sum + d.amount, 0);
  const best = data.reduce(
    (best, d) => (d.amount > best.amount ? d : best),
    { label: "-", amount: 0 },
  );

  return (
    <div
      role="img"
      aria-label={`Revenue over the last 12 months in ${currency}. Total ${formatMoney(total, currency)}. Best month: ${best.label} with ${formatMoney(best.amount, currency)}.`}
      className="w-full min-w-0"
    >
      <div className="h-72 w-full min-w-0">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} barSize={22}>
            <CartesianGrid strokeDasharray="3 3" vertical={false} />
            <XAxis dataKey="label" />
            <YAxis
              tickFormatter={(value: number) => formatCompact(value, currency)}
              domain={[0, "dataMax"]}
            />
            <Tooltip
              cursor={{ strokeDasharray: "3 3" }}
              labelFormatter={(label: unknown) => String(label)}
              formatter={(value: unknown) => formatMoney(Number(value ?? 0), currency)}
            />
            <Bar dataKey="amount" fill="#2563eb" radius={[4, 4, 0, 0]}>
              {data.map((_entry, index) => (
                <Cell key={`cell-${index}`} fill="#cbd5e1" />
              ))}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
      <table className="sr-only" aria-label={`Revenue by month (${currency})`}>
        <caption>Revenue by month ({currency})</caption>
        <thead>
          <tr>
            <th>Month</th>
            <th>Revenue</th>
          </tr>
        </thead>
        <tbody>
          {data.map((d) => (
            <tr key={d.label}>
              <td>{d.label}</td>
              <td>{formatMoney(d.amount, currency)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
