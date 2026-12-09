import * as React from "react";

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
  children,
  className,
  ...rest
}: React.InputHTMLAttributes<HTMLInputElement> & {
  label: string;
  error?: string | string[] | undefined;
  required?: boolean;
  className?: string;
}) {
  const errorMessages = Array.isArray(error) ? error : error ? [error] : [];
  return (
    <div className="mb-4">
      <label htmlFor={id} className="block text-sm font-medium text-foreground mb-1">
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
        className={`w-full min-h-[42px] rounded-xl bg-white border-[#E5E7EB] px-3.5 py-2.5 text-sm text-[#111111] placeholder:text-[#9CA3AF] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#22C55E]/50 focus:border-[#22C55E] transition-all ${
          errorMessages.length > 0 ? "border-red-500 focus:ring-red-500/50 focus:border-red-500" : ""
        } ${className ?? ""}`}
        disabled={disabled}
        aria-invalid={errorMessages.length > 0 ? "true" : "false"}
        aria-describedby={errorMessages.length > 0 ? `${id}-error` : undefined}
        {...rest}
      />
      {children}
      {errorMessages.length > 0 && (
        <p id={`${id}-error`} className="mt-1 text-sm text-red-600" role="alert">
          {errorMessages.join(" ")}
        </p>
      )}
    </div>
  );
}

export { SubmitButton } from "@/components/SubmitButton";
