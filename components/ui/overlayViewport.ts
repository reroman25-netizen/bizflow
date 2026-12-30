// Keep one document scroll lock while any overlays remain open.
let locks = 0;
let restorePage: (() => void) | undefined;

export function lockPageScroll() {
  if (locks++ === 0) {
    const root = document.documentElement;
    const { scrollX: x, scrollY: y } = window;
    const overflow = root.style.overflow;
    const gutter = root.style.scrollbarGutter;
    if (innerWidth > root.clientWidth) root.style.scrollbarGutter = "stable";
    root.style.overflow = "hidden";
    restorePage = () => {
      root.style.overflow = overflow;
      root.style.scrollbarGutter = gutter;
      if (window.scrollY !== y || window.scrollX !== x)
        window.scrollTo({ top: y, left: x, behavior: "instant" });
    };
  }
  return () => {
    if (--locks === 0) {
      restorePage?.();
      restorePage = undefined;
    }
  };
}

// Only the overlay follows the visible viewport when the keyboard appears.
export function trackOverlayViewport(element: HTMLElement) {
  const viewport = window.visualViewport;
  let frame = 0;
  const update = () => {
    frame = 0;
    if (!viewport) return;
    const zoomed = viewport.scale !== 1;
    element.style.setProperty("--overlay-height", zoomed ? "100dvh" : `${viewport.height}px`);
    element.style.setProperty("--overlay-top", zoomed ? "0px" : `${viewport.offsetTop}px`);
  };
  const schedule = () => {
    if (!frame) frame = requestAnimationFrame(update);
  };
  // WebKit can pan the page behind a fixed overlay when a gesture
  // starts on its backdrop. Leave gestures inside scrollable panels alone.
  const preventBackdropPan = (event: TouchEvent) => {
    if (event.target === element) event.preventDefault();
  };
  update();
  element.addEventListener("touchmove", preventBackdropPan, { passive: false });
  viewport?.addEventListener("resize", schedule);
  viewport?.addEventListener("scroll", schedule);
  return () => {
    cancelAnimationFrame(frame);
    element.removeEventListener("touchmove", preventBackdropPan);
    viewport?.removeEventListener("resize", schedule);
    viewport?.removeEventListener("scroll", schedule);
  };
}
