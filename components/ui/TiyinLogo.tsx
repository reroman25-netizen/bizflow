import React from "react";

interface TiyinLogoProps {
  variant?: "full" | "icon" | "app-icon";
  theme?: "light" | "dark";
  size?: "sm" | "md" | "lg";
  subtitle?: boolean;
  className?: string;
}

const sizeMap = {
  sm: { icon: 28, text: "text-[17px]", sub: "text-[9px]", gap: "gap-2" },
  md: { icon: 34, text: "text-[21px]", sub: "text-[10px]", gap: "gap-2.5" },
  lg: { icon: 44, text: "text-[28px]", sub: "text-[11px]", gap: "gap-3" },
};

export function TiyinLogo({
  variant = "full",
  theme = "light",
  size = "md",
  subtitle = false,
  className = "",
}: TiyinLogoProps) {
  const s = sizeMap[size];
  const primaryStroke = theme === "dark" ? "#FFFFFF" : "#08090D";
  const accentStroke = "#168BFF";

  const svgMark = (
    <svg
      width={s.icon}
      height={s.icon}
      viewBox="0 0 64 44"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className="shrink-0"
    >
      {/* Левое звено */}
      <path
        d="M24 6L8 15V29L24 38L34 32.2"
        stroke={primaryStroke}
        strokeWidth="5.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {/* Правое фирменное синее звено */}
      <path
        d="M40 38L56 29V15L40 6L30 11.8"
        stroke={accentStroke}
        strokeWidth="5.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {/* Центральное переплетение */}
      <path
        d="M23 16.5L32 22L41 16.5"
        stroke={accentStroke}
        strokeWidth="4.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M23 27.5L32 22L41 27.5"
        stroke={primaryStroke}
        strokeWidth="4.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );

  if (variant === "icon") {
    return <span className={`inline-flex items-center ${className}`}>{svgMark}</span>;
  }

  if (variant === "app-icon") {
    return (
      <span
        className={`inline-flex items-center justify-center rounded-[14px] bg-[#08090D] p-2 shadow-tiyin-card ${className}`}
      >
        <svg
          width={s.icon}
          height={s.icon}
          viewBox="0 0 64 44"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          aria-hidden="true"
        >
          <path
            d="M24 6L8 15V29L24 38L34 32.2"
            stroke="#FFFFFF"
            strokeWidth="5.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M40 38L56 29V15L40 6L30 11.8"
            stroke="#168BFF"
            strokeWidth="5.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M23 16.5L32 22L41 16.5"
            stroke="#168BFF"
            strokeWidth="4.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M23 27.5L32 22L41 27.5"
            stroke="#FFFFFF"
            strokeWidth="4.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </span>
    );
  }

  return (
    <span className={`inline-flex items-center ${s.gap} ${className}`}>
      {svgMark}
      <span className="flex flex-col leading-none">
        <span
          className={`font-extrabold tracking-[-0.03em] ${s.text} ${
            theme === "dark" ? "text-white" : "text-[#08090D]"
          }`}
        >
          TIYIN <span className="text-[#168BFF]">OS</span>
        </span>
        {subtitle && (
          <span
            className={`mt-1 font-medium uppercase tracking-[0.14em] ${s.sub} ${
              theme === "dark" ? "text-white/55" : "text-[#858B98]"
            }`}
          >
            BUSINESS ECOSYSTEM
          </span>
        )}
      </span>
    </span>
  );
}
