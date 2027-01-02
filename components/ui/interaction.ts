import { useEffect, useRef } from "react";

type Bridge = {
  initData?: string;
  HapticFeedback?: {
    selectionChanged(): void;
    impactOccurred(style: "light"): void;
    notificationOccurred(type: "success" | "error"): void;
  };
  BackButton?: {
    show(): void;
    hide(): void;
    onClick(fn: () => void): void;
    offClick(fn: () => void): void;
  };
};
function bridge() {
  const tg = window.Telegram?.WebApp as Bridge | undefined;
  return tg?.initData ? tg : undefined;
}
export function feedback(
  kind: "selection" | "light" | "success" | "error" = "selection",
) {
  try {
    const h = bridge()?.HapticFeedback;
    if (h) {
      if (kind === "selection") h.selectionChanged();
      else if (kind === "light") h.impactOccurred(kind);
      else h.notificationOccurred(kind);
    } else if (kind === "light") navigator.vibrate?.(12);
  } catch {
    /* Older WebViews may expose unsupported methods. */
  }
}
// One SDK subscription. A sheet above a menu consumes Back first.
const backActions: Array<() => void> = [];
const dispatchBack = () => backActions[backActions.length - 1]?.();
let back: Bridge["BackButton"];
export function useTelegramBack(action?: () => void) {
  const current = useRef(action);
  current.current = action;
  const enabled = !!action;
  useEffect(() => {
    if (!enabled) return;
    // The SDK can arrive after the first deep-linked product has opened.
    const sdk = document.querySelector(
      'script[src="https://telegram.org/js/telegram-web-app.js"]',
    );
    const run = () => current.current?.();
    backActions.push(run);
    function connect() {
      if (back) return;
      back = bridge()?.BackButton;
      if (!back) return;
      back.onClick(dispatchBack);
      back.show();
    }
    connect();
    sdk?.addEventListener("load", connect);
    window.addEventListener("tiyin-telegram-ready", connect);
    return () => {
      window.removeEventListener("tiyin-telegram-ready", connect);
      sdk?.removeEventListener("load", connect);
      const index = backActions.indexOf(run);
      if (index >= 0) backActions.splice(index, 1);
      if (!backActions.length) {
        back?.offClick(dispatchBack);
        back?.hide();
        back = undefined;
      }
    };
  }, [enabled]);
}
export function theme(color: string) {
  const hex = color.replace(/^#/, "").replace(/^(.)(.)(.)$/, "$1$1$2$2$3$3");
  const rgb = [0, 2, 4]
    .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  const light = rgb[0] * 0.2126 + rgb[1] * 0.7152 + rgb[2] * 0.0722 > 0.179;
  return {
    "--brand": color,
    "--on-brand": light ? "#000" : "white",
    "--accent": light ? "#16171a" : color,
  } as React.CSSProperties;
}
