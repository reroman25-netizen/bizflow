"use client";

import { useEffect, useRef, type ReactNode } from "react";

type Insets = { top?: number; bottom?: number; left?: number; right?: number };
const edges = ["top", "right", "bottom", "left"] as const;

export function TelegramInsets({ children, workspace = false }: { children: ReactNode; workspace?: boolean }) {
  const frame = useRef<HTMLDivElement>(null);
  useEffect(() => {
    type Bridge = {
      initData?: string;
      safeAreaInset?: Insets;
      contentSafeAreaInset?: Insets;
      onEvent?: (event: string, handler: () => void) => void;
      offEvent?: (event: string, handler: () => void) => void;
    };
    let bridge: Bridge | undefined;
    const target = frame.current;
    const events = ["safeAreaChanged", "contentSafeAreaChanged", "viewportChanged"];
    function update() {
      for (const edge of edges) {
        const safe = Math.max(0, Number(bridge?.safeAreaInset?.[edge]) || 0);
        const content = Math.max(0, Number(bridge?.contentSafeAreaInset?.[edge]) || 0);
        target?.style.setProperty("--os-device-" + edge, safe + "px");
        target?.style.setProperty("--os-content-" + edge, content + "px");
      }
    }
    function connect() {
      const next = window.Telegram?.WebApp as Bridge | undefined;
      if (!next?.initData || bridge === next) return;
      bridge = next;
      update();
      for (const event of events) next.onEvent?.(event, update);
    }
    connect();
    window.addEventListener("tiyin-telegram-ready", connect);
    return () => {
      window.removeEventListener("tiyin-telegram-ready", connect);
      for (const event of events) bridge?.offEvent?.(event, update);
    };
  }, []);
  return <div ref={frame} className={workspace ? "os-workspace-shell" : "os-shell"} data-ui-theme={workspace ? undefined : "light"}>{children}</div>;
}
