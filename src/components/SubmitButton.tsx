export function SubmitButton({
  children,
  loading,
  disabled,
  className,
  variant = "primary",
}: {
  children: React.ReactNode;
  loading?: boolean;
  disabled?: boolean;
  className?: string;
  variant?: "primary" | "sage" | "outline" | "destructive";
}) {
  const base =
    "inline-flex items-center justify-center gap-2 whitespace-nowrap text-sm font-medium rounded-xl transition-transform duration-100 active:scale-[0.98] disabled:opacity-60 disabled:pointer-events-none";
  const variants: Record<string, string> = {
    primary: "bg-charcoal text-white hover:bg-gray-800",
    sage: "bg-sage text-charcoal hover:bg-sage-dark",
    outline: "border border-border bg-white text-charcoal hover:bg-mint",
    destructive: "bg-red-600 text-white hover:bg-red-700",
  };
  const isDisabled = loading || disabled;

  return (
    <button
      type="submit"
      disabled={isDisabled}
      className={`${base} ${variants[variant]} ${className || ""}`}
    >
      {loading ? (
        <span className="flex items-center justify-center gap-2">
          {children} <span className="animate-spin">↻</span>
        </span>
      ) : (
        children
      )}
    </button>
  );
}
