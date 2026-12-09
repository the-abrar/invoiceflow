"use client";

import { useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/Button";

const RANGES = ["Last 30 days", "This Quarter", "Year to Date"];

interface DashboardSubHeaderProps {
  orgSlug: string;
}

export function DashboardSubHeader({ orgSlug }: DashboardSubHeaderProps) {
  const [range, setRange] = useState(RANGES[0]);

  return (
    <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 mb-6 border-b border-[#E5E7EB] pb-6">
      <div className="flex items-center gap-4">
        <div>
          <h2 className="text-lg font-bold text-[#111111] tracking-tight">Overview</h2>
          <p className="text-xs text-[#6B7280]">Workspace · {orgSlug}</p>
        </div>
        <div className="inline-flex items-center gap-1 rounded-xl border border-[#E5E7EB] bg-white px-1 py-0.5">
          {RANGES.map((r) => (
            <button
              key={r}
              onClick={() => setRange(r)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-all ${
                range === r
                  ? "bg-[#111111] text-white shadow-xs"
                  : "text-[#6B7280] hover:text-[#111111] hover:bg-[#F3F4F6]"
              }`}
            >
              {r}
            </button>
          ))}
        </div>
        <span className="text-xs text-[#6B7280] ml-3">Last updated just now</span>
      </div>
      <div className="flex items-center gap-2">
        <Button variant="glass">Generate Report</Button>
        <Link href={`/dashboard/${orgSlug}/invoices/new`}>
          <Button variant="primary">+ New Invoice</Button>
        </Link>
      </div>
    </div>
  );
}
