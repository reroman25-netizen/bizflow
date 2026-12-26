import { useLayoutEffect, useRef, ReactNode } from "react";
import { X } from "lucide-react";
import { useTelegramBack } from "./interaction";

// Native modal focus isolation. The panel follows the pointer without React renders.
export function Sheet({
  title,
  close,
  busy,
  children,
  mode,
  presentation = "sheet",
  canDismiss,
  onModeChange,
}: {
  title: string;
  mode?: "auto" | "half" | "large" | "full";
  presentation?: "sheet" | "dialog";
  canDismiss?: () => boolean;
  onModeChange?: (mode: "half" | "large" | "full") => void;
  close: () => void;
  busy?: boolean;
  children: ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const shade = useRef<HTMLDivElement>(null);
  const state = useRef({
    y: 0,
    velocity: 0,
    frame: 0,
    closing: false,
    height: 1,
  });
  const drag = useRef<
    | {
        start: number;
        time: number;
        last: number;
        id: number;
      }
    | undefined
  >(undefined);
  const latest = useRef({ close, busy, canDismiss });
  latest.current = { close, busy, canDismiss };
  function paint(y: number) {
    const s = state.current;
    s.y = y;
    panel.current!.style.transform = "translate3d(0," + y + "px,0)";
    shade.current!.style.opacity = String(Math.max(0, 1 - y / s.height));
  }
  function settle(exit = false) {
    const s = state.current;
    if (s.closing) return;
    s.closing = exit;
    panel.current!.inert = exit;
    cancelAnimationFrame(s.frame);
    s.height = panel.current!.offsetHeight + 32;
    const target = exit ? s.height : 0;
    const origin = s.y;
    const started = performance.now();
    const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
    let last = performance.now();
    function tick(now: number) {
      if (mode || presentation === "dialog") {
        const progress = reduced ? 1 : Math.min(1, (now - started) / 440);
        paint(origin + (target - origin) * (1 - (1 - progress) ** 3));
        if (progress < 1) s.frame = requestAnimationFrame(tick);
        else if (exit) latest.current.close();
        return;
      }
      const dt = Math.min(0.032, (now - last) / 1000);
      last = now;
      // Analytic critically damped spring, velocity in CSS pixels per second.
      const w = exit ? 30 : 23;
      const d = s.y - target;
      const b = s.velocity + w * d;
      const decay = Math.exp(-w * dt);
      s.velocity = (s.velocity - w * b * dt) * decay;
      const y = target + (d + b * dt) * decay;
      if (
        reduced ||
        (Math.abs(y - target) < 0.5 && Math.abs(s.velocity) < 14)
      ) {
        paint(target);
        if (exit) latest.current.close();
        return;
      }
      paint(y);
      s.frame = requestAnimationFrame(tick);
    }
    s.frame = requestAnimationFrame(tick);
  }
  function dismiss() {
    if (!latest.current.busy && latest.current.canDismiss?.() !== false) settle(true);
  }
  useTelegramBack(dismiss);
  useLayoutEffect(() => {
    const el = dialog.current!;
    const root = document.documentElement;
    const prev = root.style.overflow;
    const y = window.scrollY;
    const trigger = document.activeElement;
    root.style.overflow = "hidden";
    el.showModal();
    const viewport = window.visualViewport;
    function resize() {
      el.style.height = (viewport?.height ?? innerHeight) + "px";
      el.style.top = (viewport?.offsetTop ?? 0) + "px";
    }
    resize();
    viewport?.addEventListener("resize", resize);
    viewport?.addEventListener("scroll", resize);
    paint(panel.current!.offsetHeight + 32);
    settle();
    return () => {
      cancelAnimationFrame(state.current.frame);
      el.close();
      root.style.overflow = prev;
      if (trigger instanceof HTMLElement && trigger.isConnected)
        trigger.focus({ preventScroll: true });
      if (window.scrollY !== y)
        window.scrollTo({ top: y, behavior: "instant" });
      viewport?.removeEventListener("resize", resize);
      viewport?.removeEventListener("scroll", resize);
    };
  }, []);
  return (
    <dialog
      ref={dialog}
      className="native-dialog"
      aria-label={title}
      data-ui-sheet={mode}
      data-ui-overlay={presentation}
      onCancel={(e) => {
        e.preventDefault();
        dismiss();
      }}
    >
      <div ref={shade} className="veil" onClick={dismiss} />
      <div ref={panel} className="native-panel">
        <div
          className="grip"
          onPointerDown={(e) => {
            if (!e.isPrimary || busy || state.current.closing || e.button !== 0)
              return;
            cancelAnimationFrame(state.current.frame);
            e.currentTarget.setPointerCapture(e.pointerId);
            drag.current = {
              id: e.pointerId,
              start: e.clientY - state.current.y,
              time: e.timeStamp,
              last: e.clientY,
            };
            state.current.velocity = 0;
          }}
          onPointerMove={(e) => {
            const d = drag.current;
            if (!d || e.pointerId !== d.id || state.current.closing) return;
            const dy = e.clientY - d.start;
            state.current.velocity = Math.max(
              -1500,
              Math.min(
                2000,
                (1000 * (e.clientY - d.last)) /
                  Math.max(8, e.timeStamp - d.time),
              ),
            );
            d.last = e.clientY;
            d.time = e.timeStamp;
            paint(dy < 0 ? dy * 0.12 : dy);
          }}
          onLostPointerCapture={(e) => {
            if (drag.current) {
              drag.current = undefined;
              settle();
            }
          }}
          onPointerUp={(e) => {
            const d = drag.current;
            if (!d || d.id !== e.pointerId) return;
            drag.current = undefined;
            const s = state.current;
            if (e.timeStamp - d.time > 100) s.velocity = 0;
            settle();
            const delta = e.clientY - d.start;
            if (onModeChange && delta < -45 && mode !== "full") {
              onModeChange(mode === "large" ? "full" : "large");
            } else if (onModeChange && delta > 70 && (mode === "large" || mode === "full")) {
              onModeChange(mode === "full" ? "large" : "half");
            } else if (s.y > panel.current!.offsetHeight * 0.24 || (s.y > 20 && s.velocity > 650)) {
              dismiss();
            }
          }}
        />
        <button
          className="dismiss"
          disabled={busy}
          aria-label="Закрыть"
          onClick={dismiss}
        >
          <X size={19} />
        </button>
        {children}
      </div>
    </dialog>
  );
}
