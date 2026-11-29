"use client";

import React, { useEffect } from "react";
import { X } from "lucide-react";

interface BottomSheetProps {
  open: boolean;
  onClose: () => void;
  title?: string;
  subtitle?: string;
  children: React.ReactNode;
}

export function BottomSheet({
  open,
  onClose,
  title,
  subtitle,
  children,
}: BottomSheetProps) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center sm:items-center"
      role="dialog"
      aria-modal="true"
    >
      {/* Затемнение фона */}
      <div
        onClick={onClose}
        className="absolute inset-0 bg-[#08090D]/45 backdrop-blur-[4px] animate-tiyin-fade-in"
      />

      {/* Шторка */}
      <div className="relative z-10 w-full max-w-[460px] rounded-t-[28px] bg-white pb-[max(20px,env(safe-area-inset-bottom))] shadow-tiyin-sheet animate-tiyin-sheet-up sm:rounded-[28px]">
        {/* Индикатор свайпа */}
        <div className="flex justify-center pt-3 pb-1 sm:hidden">
          <span className="h-1 w-10 rounded-full bg-[#DCE0E8]" />
        </div>

        {(title || subtitle) && (
          <div className="flex items-start justify-between gap-3 px-5 pt-3 pb-3">
            <div>
              {title && (
                <h3 className="text-[19px] font-bold tracking-[-0.02em] text-[#08090D]">
                  {title}
                </h3>
              )}
              {subtitle && (
                <p className="mt-0.5 text-[13px] text-[#858B98]">{subtitle}</p>
              )}
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Закрыть"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#F1F3F6] text-[#08090D] tiyin-press hover:bg-[#E6E9EF]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        <div className="max-h-[78vh] overflow-y-auto px-5 pt-1">{children}</div>
      </div>
    </div>
  );
}
