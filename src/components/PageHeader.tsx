"use client";

interface PageHeaderProps {
  title: string;
  subtitle?: string;
  right?: React.ReactNode;
}

export function PageHeader({ title, subtitle, right }: PageHeaderProps) {
  return (
    <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 mb-6">
      <div>
        <h1 className="font-display text-xl font-bold tracking-tight text-charcoal">{title}</h1>
        {subtitle && <p className="text-sm text-foreground/50">{subtitle}</p>}
      </div>
      {right && (
        <div className="flex items-center gap-3">{right}</div>
      )}
    </div>
  );
}
