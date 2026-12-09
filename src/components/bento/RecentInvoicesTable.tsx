"use client";

import { useState } from "react";
import { formatMoney, type Currency } from "@/lib/money";

interface InvoiceRow {
  id: string;
  number: number;
  status: "DRAFT" | "SENT" | "PAID";
  issueDate: Date | string;
  client: { name: string; email: string } | null;
  total: number;
}

interface RecentInvoicesTableProps {
  invoices: InvoiceRow[];
  currency: Currency;
}

const TABS: { value: "all" | "unpaid" | "pending" | "paid"; label: string }[] = [
  { value: "all", label: "All" },
  { value: "unpaid", label: "Unpaid" },
  { value: "pending", label: "Pending" },
  { value: "paid", label: "Paid" },
];

function initials(name: string): string {
  return name
    .split(" ")
    .map((part) => part.charAt(0))
    .filter(Boolean)
    .join("")
    .slice(0, 2)
    .toUpperCase();
}

export function RecentInvoicesTable({ invoices, currency }: RecentInvoicesTableProps) {
  const [tab, setTab] = useState<"all" | "unpaid" | "pending" | "paid">("all");
  const [query, setQuery] = useState("");

  const filtered = invoices.filter((inv) => {
    const byTab =
      tab === "all"
        ? true
        : tab === "paid"
          ? inv.status === "PAID"
          : tab === "pending"
            ? inv.status === "SENT"
            : inv.status === "SENT";
    const byQuery =
      query === "" ||
      inv.number.toString().includes(query) ||
      inv.client?.name.toLowerCase().includes(query.toLowerCase()) ||
      inv.client?.email.toLowerCase().includes(query.toLowerCase());
    return byTab && byQuery;
  });

  const pageCount = Math.max(1, Math.ceil(filtered.length / 10));

  return (
    <div className="rounded-xl border border-[#E5E7EB] bg-white shadow-[0_1px_2px_rgba(0,0,0,0.03)] p-0">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 px-5 py-4 border-b border-[#F3F4F6]">
        <div className="flex items-center gap-2">
          {TABS.map((t) => {
            const active = tab === t.value;
            return (
              <button
                key={t.value}
                onClick={() => setTab(t.value)}
                className={`px-3 py-1.5 text-xs font-medium transition-all border-b-2 ${
                  active
                    ? "text-[#111111] border-[#22C55E] font-semibold"
                    : "text-[#6B7280] border-transparent hover:text-[#111111] hover:bg-[#F3F4F6] rounded-lg"
                }`}
              >
                {t.label}
              </button>
            );
          })}
        </div>
        <div className="flex-1 lg:flex-0 lg:w-[220px]">
          <input
            type="search"
            placeholder="⌘F"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className="w-full px-3 py-1.5 rounded-xl border border-[#E5E7EB] text-xs text-[#111111] placeholder:text-[#9CA3AF] focus:outline-none focus:ring-1 focus:ring-[#22C55E]"
          />
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-sm text-left border-collapse">
          <thead>
            <tr className="border-b border-[#F3F4F6]">
              <th className="px-4 py-3 text-[10px] uppercase font-semibold text-[#6B7280] w-8"></th>
              <th className="px-4 py-3 text-[10px] uppercase font-semibold text-[#6B7280]">Client</th>
              <th className="px-4 py-3 text-[10px] uppercase font-semibold text-[#6B7280]">Issue Date</th>
              <th className="px-4 py-3 text-[10px] uppercase font-semibold text-[#6B7280]">Contact Email</th>
              <th className="px-4 py-3 text-[10px] uppercase font-semibold text-[#6B7280] text-right">Value</th>
              <th className="px-4 py-3 text-[10px] uppercase font-semibold text-[#6B7280] text-right"></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#F3F4F6]">
            {filtered.slice(0, 10).map((inv) => (
              <tr
                key={inv.id}
                className="transition-colors hover:bg-[#F9FAFB]"
              >
                <td className="px-4 py-3">
                  <input type="checkbox" className="w-3.5 h-3.5 rounded border-[#E5E7EB] text-[#22C55E] focus:ring-[#22C55E]" aria-hidden="true" />
                </td>
                <td className="px-4 py-3">
                  <div className="flex items-center gap-2.5">
                    <span className="w-6 h-6 rounded-full bg-[#F3F4F6] flex items-center justify-center text-[10px] font-bold text-[#6B7280]">
                      {inv.client ? initials(inv.client.name) : "—"}
                    </span>
                    <div>
                      <div className="font-medium text-[#111111]">{inv.client ? inv.client.name : "—"}</div>
                      <div className="text-[10px] text-[#6B7280]">{inv.client ? inv.client.email : "—"}</div>
                    </div>
                  </div>
                </td>
                <td className="px-4 py-3 text-[#6B7280]">{new Date(inv.issueDate).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })}</td>
                <td className="px-4 py-3 text-[#6B7280]">{inv.client ? inv.client.email : "—"}</td>
                <td className="px-4 py-3 text-right font-medium text-[#111111] tabular-nums">{formatMoney(inv.total, currency)}</td>
                <td className="px-4 py-3 text-right">
                  <div className="inline-flex items-center gap-1">
                    <button className="text-[#6B7280] hover:text-[#111111]" aria-label="Options">
                      ⋮
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="px-5 py-3 border-t border-[#F3F4F6] flex items-center justify-between">
        <div className="text-xs text-[#6B7280]">
          Show by <span className="ml-1 mr-1 font-medium text-[#111111]">10</span>
          <select
            defaultValue="10"
            className="text-xs text-[#111111] border border-[#E5E7EB] rounded px-1.5 py-0.5 bg-white focus:outline-none focus:ring-1 focus:ring-[#22C55E]"
          >
            <option>10</option>
            <option>25</option>
            <option>50</option>
          </select>
        </div>
        <div className="flex items-center gap-2 text-xs text-[#6B7280]">
          <span className="font-medium text-[#111111]">1</span>
          <span className="font-medium text-[#111111]">/</span>
          <span className="font-medium text-[#111111]">{pageCount}</span>
          <button className="px-2 py-1 rounded text-[#111111] hover:bg-[#F3F4F6]">‹</button>
          <button className="px-2 py-1 rounded text-[#111111] hover:bg-[#F3F4F6]">›</button>
        </div>
      </div>
    </div>
  );
}
