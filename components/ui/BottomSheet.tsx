"use client";

import React from "react";
import { Sheet } from "./Sheet";

interface BottomSheetProps {
  open: boolean;
  onClose: () => void;
  title?: string;
  subtitle?: string;
  children: React.ReactNode;
  mode?: React.ComponentProps<typeof Sheet>["mode"];
  onModeChange?: React.ComponentProps<typeof Sheet>["onModeChange"];
  canDismiss?: () => boolean;
}

export function BottomSheet({
  open,
  onClose,
  title,
  subtitle,
  children,
  mode,
  onModeChange,
  canDismiss,
}: BottomSheetProps) {
  if (!open) return null;
  return (
    <Sheet title={title || subtitle || "Действия"} close={onClose} mode={mode}
      onModeChange={onModeChange} canDismiss={canDismiss}>
      {title && <h2 className="ui-sheet-title">{title}</h2>}
      <div className="overflow-y-auto px-5 py-4">
        {subtitle && (
          <p className="text-sm text-tiyin-muted mb-3">{subtitle}</p>
        )}
        {children}
      </div>
    </Sheet>
  );
}
