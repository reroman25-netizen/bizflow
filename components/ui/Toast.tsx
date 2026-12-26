"use client";

import React, { useEffect } from "react";
import { CheckCircle2, Info, AlertCircle, TriangleAlert, X } from "lucide-react";

export interface ToastProps {
  open: boolean;
  message: string;
  tone?: "blue" | "success" | "danger" | "warning" | "info" | "error";
  duration?: number | null;
  placement?: "top" | "bottom";
  onClose: () => void;
}

export function Toast({
  open,
  message,
  tone = "blue",
  duration = 2600,
  placement = "bottom",
  onClose,
}: ToastProps) {
  useEffect(() => {
    if (!open || duration === null) return;
    const timer = setTimeout(onClose, duration);
    return () => clearTimeout(timer);
  }, [open, duration, onClose]);

  if (!open) return null;

  const icon =
    tone === "success" ? (
      <CheckCircle2 className="h-5 w-5 text-[#12B76A]" />
    ) : (tone === "danger" || tone === "error") ? (
      <AlertCircle className="h-5 w-5 text-[#F04438]" />
    ) : tone === "warning" ? (
      <TriangleAlert className="h-5 w-5 text-amber-400" />
    ) : (
      <Info className="h-5 w-5 text-[#168BFF]" />
    );

  return (
    <div data-ui-toast={placement} role={tone === "danger" || tone === "error" ? "alert" : "status"} className="fixed bottom-24 left-1/2 z-50 w-[calc(100%-32px)] max-w-[380px] -translate-x-1/2 animate-tiyin-toast-in">
      <div className="flex items-center gap-3 rounded-full border border-[#E9ECF1] bg-white px-4 py-3 shadow-tiyin-float">
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-tiyin-bg">
          {icon}
        </span>
        <span className="text-[14px] font-semibold tracking-[-0.01em] text-tiyin-ink">
          {message}
        </span>
        {duration === null && <button type="button" aria-label="Закрыть уведомление" onClick={onClose}><X size={20} /></button>}
      </div>
    </div>
  );
}
