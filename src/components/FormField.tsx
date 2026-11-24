export function FormField({
  id,
  label,
  type = "text",
  error,
  required = true,
  autoComplete,
  placeholder,
  value,
  defaultValue,
  onChange,
  disabled,
}: {
  id: string;
  label: string;
  type?: string;
  error?: string | string[] | undefined;
  required?: boolean;
  autoComplete?: string;
  placeholder?: string;
  value?: string;
  defaultValue?: string;
  onChange?: (event: React.ChangeEvent<HTMLInputElement>) => void;
  disabled?: boolean;
}) {
  const errorMessages = Array.isArray(error) ? error : error ? [error] : [];
  return (
    <div className="mb-4">
      <label htmlFor={id} className="block text-sm font-medium text-gray-700 mb-1">
        {label}
      </label>
      <input
        id={id}
        name={id}
        type={type}
        placeholder={placeholder}
        required={required}
        autoComplete={autoComplete}
        value={value}
        defaultValue={defaultValue}
        onChange={onChange}
        disabled={disabled}
        className={`w-full px-3 py-2 border rounded-md ${
          errorMessages.length > 0 ? "border-red-500 focus:ring-red-500" : "border-gray-300 focus:ring-blue-500"
        } focus:outline-none focus:ring-1 transition-colors`}
        aria-invalid={errorMessages.length > 0 ? "true" : "false"}
        aria-describedby={errorMessages.length > 0 ? `${id}-error` : undefined}
      />
      {errorMessages.length > 0 && (
        <p id={`${id}-error`} className="mt-1 text-sm text-red-600" role="alert">
          {errorMessages.join(" ")}
        </p>
      )}
    </div>
  );
}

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
