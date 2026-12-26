import React from "react";

export type ButtonVariant =
  | "primary"
  | "dark"
  | "soft"
  | "secondary"
  | "ghost"
  | "danger"
  | "outline"
  | "success";

export type ButtonSize = "sm" | "md" | "lg" | "icon";

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  fullWidth?: boolean;
  loading?: boolean;
  leftIcon?: React.ReactNode;
  rightIcon?: React.ReactNode;
}

const variantClasses: Record<ButtonVariant, string> = {
  outline: "border border-current bg-transparent",
  success: "bg-green-700 text-white",
  primary:
    "bg-tiyin-blue text-white disabled:opacity-50",
  dark:
    "bg-[#08090D] text-white hover:bg-[#1A1C24] shadow-tiyin-card disabled:bg-[#08090D]/50",
  soft:
    "bg-[#E8F3FF] text-[#0B6FD6] hover:bg-[#D7EBFF] disabled:opacity-50",
  secondary:
    "bg-[#F1F3F6] text-tiyin-ink hover:bg-[#E6E9EF] disabled:opacity-50",
  ghost:
    "bg-transparent text-tiyin-ink hover:bg-[#F1F3F6] disabled:opacity-50",
  danger:
    "bg-[#FEF3F2] text-[#F04438] hover:bg-[#FEE4E2] disabled:opacity-50",
};

const sizeClasses: Record<ButtonSize, string> = {
  sm: "h-9 px-3.5 text-[13px] rounded-full gap-1.5",
  md: "h-11 px-5 text-[14px] rounded-full gap-2",
  lg: "h-[52px] px-6 text-[15px] rounded-full gap-2",
  icon: "h-10 w-10 p-0 rounded-full justify-center",
};

export function Button({
  variant = "primary",
  size = "md",
  fullWidth = false,
  loading = false,
  leftIcon,
  rightIcon,
  className = "",
  disabled,
  children,
  ...props
}: ButtonProps) {
  return (
    <button
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      data-ui-button={variant}
      data-ui-size={size}
      className={[
        "inline-flex items-center justify-center font-semibold tracking-[-0.01em] tiyin-press select-none whitespace-nowrap",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#168BFF]/40",
        "disabled:pointer-events-none",
        variantClasses[variant],
        sizeClasses[size],
        fullWidth ? "w-full" : "",
        className,
      ]
        .filter(Boolean)
        .join(" ")}
      {...props}
    >
      {loading ? (
        <span className="h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent" />
      ) : (
        leftIcon
      )}
      {children}
      {!loading && rightIcon}
    </button>
  );
}
