interface StatCardProps {
  label: string;
  value: string | number;
  hint?: string;
  accent?: boolean;
}

export function StatCard({ label, value, hint, accent = false }: StatCardProps) {
  const badge = accent
    ? "bg-[#FEE2E2] text-[#991B1B] border-[#FCA5A5]"
    : "bg-[#DCFCE7] text-[#166534] border-[#86EFAC]";
  const labelColor = "text-[#6B7280]";
  const valueColor = "text-[#111111] tabular-nums";

  return (
    <div className="rounded-xl border border-[#E5E7EB] bg-white shadow-[0_1px_2px_rgba(0,0,0,0.03)] p-5">
      <div className="flex items-center justify-between mb-2">
        <p className={`text-sm font-medium ${labelColor}`}>{label}</p>
        <span className={`px-2 py-0.5 rounded text-xs font-medium border ${badge}`}>
          {accent ? "Overdue" : "Paid"}
        </span>
      </div>
      <p className={`font-display text-2xl font-semibold ${valueColor} mt-0.5`}>{value}</p>
      {hint && <p className="text-xs text-[#6B7280] mt-2">{hint}</p>}
    </div>
  );
}
