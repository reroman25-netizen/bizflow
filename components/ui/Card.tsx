import React from "react";

export interface CardProps extends React.HTMLAttributes<HTMLDivElement> {
  padding?: "none" | "sm" | "md" | "lg";
  interactive?: boolean;
  tone?: "surface" | "subtle" | "dark";
}

const paddingMap = {
  none: "",
  sm: "p-3",
  md: "p-4",
  lg: "p-5",
};

const toneMap = {
  surface: "ui-panel text-tiyin-ink",
  subtle: "bg-[#F1F3F6] border border-transparent text-tiyin-ink",
  dark: "bg-[#08090D] border border-white/10 shadow-tiyin-card text-white",
};

export function Card({
  padding = "md",
  interactive = false,
  tone = "surface",
  className = "",
  children,
  ...props
}: CardProps) {
  return (
    <div
      className={[
        "rounded-[20px]",
        toneMap[tone],
        paddingMap[padding],
        interactive
          ? "tiyin-press cursor-pointer hover:shadow-tiyin-card-hover"
          : "",
        className,
      ]
        .filter(Boolean)
        .join(" ")}
      {...props}
    >
      {children}
    </div>
  );
}
