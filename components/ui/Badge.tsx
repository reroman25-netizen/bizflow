import React from "react";

export type BadgeTone =
  | "blue"
  | "dark"
  | "success"
  | "warning"
  | "danger"
  | "neutral";

export interface BadgeProps extends React.HTMLAttributes<HTMLSpanElement> {
  tone?: BadgeTone;
  dot?: boolean;
}

const toneClasses: Record<BadgeTone, string> = {
  blue: "bg-[#E8F3FF] text-[#0B6FD6]",
  dark: "bg-[#08090D] text-white",
  success: "bg-[#ECFDF3] text-[#027A48]",
  warning: "bg-[#FFFAEB] text-[#B54708]",
  danger: "bg-[#FEF3F2] text-[#D92D20]",
  neutral: "bg-[#F1F3F6] text-[#4E5564]",
};

const dotClasses: Record<BadgeTone, string> = {
  blue: "bg-tiyin-blue",
  dark: "bg-white",
  success: "bg-[#12B76A]",
  warning: "bg-[#F79009]",
  danger: "bg-[#F04438]",
  neutral: "bg-[#858B98]",
};

export function Badge({
  tone = "blue",
  dot = false,
  className = "",
  children,
  ...props
}: BadgeProps) {
  return (
    <span
      className={[
        "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[12px] font-semibold leading-none tracking-[-0.01em]",
        toneClasses[tone],
        className,
      ]
        .filter(Boolean)
        .join(" ")}
      {...props}
    >
      {dot && <span className={`h-1.5 w-1.5 rounded-full ${dotClasses[tone]}`} />}
      {children}
    </span>
  );
}
