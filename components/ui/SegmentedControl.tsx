"use client";

import React from "react";

export interface SegmentedOption<T extends string> {
  value: T;
  label: string;
  subtitle?: string;
  icon?: React.ReactNode;
}

interface SegmentedControlProps<T extends string> {
  options: SegmentedOption<T>[];
  value: T;
  onChange: (value: T) => void;
  className?: string;
}

export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  className = "",
}: SegmentedControlProps<T>) {
  const activeIndex = Math.max(
    0,
    options.findIndex((opt) => opt.value === value)
  );

  return (
    <div
      className={`relative grid rounded-[16px] bg-[#F1F3F6] p-1 ${className}`}
      style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}
      role="tablist"
    >
      {/* Плавно скользящая белая подложка */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute bottom-1 top-1 rounded-[12px] bg-white shadow-tiyin-card transition-transform duration-300 ease-spring"
        style={{
          width: `calc((100% - 8px) / ${options.length})`,
          left: "4px",
          transform: `translateX(${activeIndex * 100}%)`,
        }}
      />

      {options.map((option) => {
        const isActive = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            role="tab"
            aria-selected={isActive}
            onClick={() => onChange(option.value)}
            className={`relative z-10 flex flex-col items-center justify-center rounded-[12px] px-3 py-2 text-center transition-colors duration-200 ${
              isActive ? "text-tiyin-ink" : "text-tiyin-muted hover:text-tiyin-ink"
            }`}
          >
            <span className="inline-flex items-center gap-1.5 text-[14px] font-semibold leading-tight">
              {option.icon}
              {option.label}
            </span>
            {option.subtitle && (
              <span
                className={`mt-0.5 text-[11px] font-medium leading-tight ${
                  isActive ? "text-[#168BFF]" : "text-tiyin-muted"
                }`}
              >
                {option.subtitle}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
