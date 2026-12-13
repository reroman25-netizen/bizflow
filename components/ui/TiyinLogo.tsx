import React from "react";

interface TiyinLogoProps {
  variant?: "full" | "icon" | "app-icon";
  theme?: "light" | "dark";
  size?: "sm" | "md" | "lg";
  subtitle?: boolean;
  className?: string;
}

const sizeMap = {
  sm: { iconH: 24, text: "text-[17px]", sub: "text-[9px]", gap: "gap-2" },
  md: { iconH: 30, text: "text-[21px]", sub: "text-[10px]", gap: "gap-2.5" },
  lg: { iconH: 40, text: "text-[28px]", sub: "text-[11px]", gap: "gap-3" },
};

export function TiyinLogo({
  variant = "full",
  theme = "light",
  size = "md",
  subtitle = false,
  className = "",
}: TiyinLogoProps) {
  const s = sizeMap[size];
  const markSrc =
    theme === "dark" ? "/tiyin-mark-dark.png" : "/tiyin-mark-light.png";

  const markImg = (
    <img
      src={markSrc}
      alt="TIYIN OS"
      style={{ height: `${s.iconH}px`, width: "auto" }}
      className="block shrink-0 object-contain select-none"
      draggable={false}
    />
  );

  if (variant === "icon") {
    return (
      <span className={`inline-flex items-center ${className}`}>{markImg}</span>
    );
  }

  if (variant === "app-icon") {
    return (
      <span
        className={`inline-flex items-center justify-center rounded-[14px] bg-[#08090D] px-2 py-2.5 shadow-tiyin-card ${className}`}
      >
        <img
          src="/tiyin-mark-dark.png"
          alt="TIYIN OS"
          style={{ height: `${Math.round(s.iconH * 0.9)}px`, width: "auto" }}
          className="block shrink-0 object-contain select-none"
          draggable={false}
        />
      </span>
    );
  }

  return (
    <span className={`inline-flex items-center ${s.gap} ${className}`}>
      {markImg}
      <span className="flex flex-col leading-none">
        <span
          className={`font-extrabold tracking-[-0.03em] ${s.text} ${
            theme === "dark" ? "text-white" : "text-tiyin-ink"
          }`}
        >
          TIYIN <span className="text-[#168BFF]">OS</span>
        </span>
        {subtitle && (
          <span
            className={`mt-1 font-medium uppercase tracking-[0.14em] ${s.sub} ${
              theme === "dark" ? "text-white/55" : "text-tiyin-muted"
            }`}
          >
            BUSINESS ECOSYSTEM
          </span>
        )}
      </span>
    </span>
  );
}
