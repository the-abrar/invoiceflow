export function SubmitButton({
  children,
  loading,
  disabled,
  className,
}: {
  children: React.ReactNode;
  loading?: boolean;
  disabled?: boolean;
  className?: string;
}) {
  return (
    <button
      type="submit"
      disabled={loading || disabled}
      className={`w-full px-4 py-2 bg-blue-600 text-white rounded-md font-medium hover:bg-blue-700 disabled:bg-gray-300 disabled:cursor-not-allowed transition-colors ${className || ""}`}
    >
      {loading ? <span className="flex items-center justify-center gap-2">{children} <span className="animate-spin ml-2">↻</span></span> : children}
    </button>
  );
}
