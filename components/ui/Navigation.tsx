"use client";

import { useLayoutEffect, useRef, type ReactNode } from "react";
import { feedback } from "./interaction";

type Destination<T> = {
  id: T;
  label: string;
  icon: ReactNode;
  activeIcon?: ReactNode;
  badge?: number;
  caption?: string;
  accessibleName?: string;
};

export function Navigation<T extends string>({
  items,
  current,
  onSelect,
  label,
  className = "",
  variant = "compact",
}: {
  items: readonly Destination<T>[];
  current: T;
  onSelect: (id: T) => void;
  label: string;
  className?: string;
  variant?: "compact" | "standard" | "floating" | "capsule";
}) {
  const dock = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return;
    const update = () => {
      const keyboard =
        document.activeElement?.matches(
          "input,textarea,[contenteditable=true]",
        ) &&
        innerHeight - viewport.height > 120 &&
        viewport.scale === 1;
      if (dock.current)
        dock.current.style.visibility = keyboard ? "hidden" : "";
    };
    viewport.addEventListener("resize", update);
    return () => viewport.removeEventListener("resize", update);
  }, []);
  const index = items.findIndex((item) => item.id === current);
  return (
    <nav
      ref={dock}
      aria-label={label}
      data-ui-navigation={variant}
      className={`ui-dock ${className}`}
      style={{ gridTemplateColumns: `repeat(${items.length},minmax(0,1fr))` }}
    >
      {index >= 0 && (
        <div
          aria-hidden
          className="ui-selection"
          style={{
            width: `calc((100% - 10px) / ${items.length})`,
            transform: `translateX(${index * 100}%)`,
          }}
        />
      )}
      {items.map((item) => (
        <button
          key={item.id}
          type="button"
          aria-current={current === item.id ? "page" : undefined}
          aria-label={item.accessibleName ?? item.label}
          onClick={() => {
            feedback();
            onSelect(item.id);
          }}
        >
          {current === item.id ? item.activeIcon ?? item.icon : item.icon}
          <span>{item.caption ?? item.label}</span>
          {!!item.badge && <b key={item.badge}>{item.badge}</b>}
        </button>
      ))}
    </nav>
  );
}

// Apply the pending offset after React commits the new content, before paint.
export function useScreenPosition(screen: string) {
  const target = useRef(0);
  const previous = useRef(screen);
  useLayoutEffect(() => {
    if (screen === previous.current) return;
    previous.current = screen;
    window.scrollTo({ top: target.current, behavior: "instant" });
    target.current = 0;
  }, [screen]);
  return target;
}
