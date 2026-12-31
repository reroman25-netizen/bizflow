import { useEffect, useState, useRef } from "react";
import {
  Store,
  LayoutGrid,
  ShoppingCart,
  UserRound,
  ChevronLeft,
  ChevronRight,
} from "lucide-react";
import { formatKZT } from "@/lib/format";
import { Navigation } from "../ui/Navigation";
const tabs = [
  ["shop", "Магазин", Store],
  ["catalog", "Каталог", LayoutGrid],
  ["cart", "Корзина", ShoppingCart],
  ["profile", "Профиль", UserRound],
] as const;
type Tab = (typeof tabs)[number][0];
export function Dock({
  tab,
  count,
  total,
  select,
}: {
  tab: Tab;
  count: number;
  total: number;
  select: (tab: Tab) => void;
}) {
  return <Navigation className="store-dock" label="Навигация магазина" current={tab}
    onSelect={select} items={tabs.map(([id, label, Icon]) => ({
      id, label, icon: <Icon size={22} />,
      accessibleName: id === "cart" && count ? `Корзина, ${count}, ${formatKZT(total)}` : label,
      ...(id === "cart" && count ? { badge: count, caption: formatKZT(total) } : {})
    }))} />;
}
export function Gallery({ photos, name }: { photos: string[]; name: string }) {
  const strip = useRef<HTMLDivElement>(null);
  const [index, setIndex] = useState(0);
  function show(i: number) {
    const el = strip.current!;
    el.scrollTo({
      left: el.clientWidth * ((i + photos.length) % photos.length),
      behavior: matchMedia("(prefers-reduced-motion: reduce)").matches
        ? "instant"
        : "smooth",
    });
  }
  return (
    <div className="store-gallery">
      <div
        ref={strip}
        className="no-scrollbar"
        onScroll={(e) => {
          const el = e.currentTarget;
          setIndex(
            Math.max(
              0,
              Math.min(
                photos.length - 1,
                Math.round(el.scrollLeft / el.clientWidth),
              ),
            ),
          );
        }}
      >
        {photos.map((url, i) => (
          <img
            key={i}
            src={url}
            alt={name + " · " + (i + 1)}
            loading={i ? "lazy" : "eager"}
            draggable={false}
          />
        ))}
      </div>
      {photos.length > 1 && (
        <>
          <button aria-label="Предыдущее фото" onClick={() => show(index - 1)}>
            <ChevronLeft />
          </button>
          <button aria-label="Следующее фото" onClick={() => show(index + 1)}>
            <ChevronRight />
          </button>
          <span>
            {index + 1} / {photos.length}
          </span>
        </>
      )}
    </div>
  );
}

export function SlideVideo({ src, paused, poster, defer, fallback, onFrame }: {
  src: string;
  paused: boolean;
  poster?: string;
  defer?: boolean;
  fallback?: string;
  onFrame?: (frame: HTMLVideoElement | null) => void;
}) {
  const [visibleSource, setVisibleSource] = useState(!defer);
  const [original, setOriginal] = useState(false);
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    if (!defer || visibleSource) return;
    const video = ref.current!;
    if (typeof IntersectionObserver === "undefined") {
      setVisibleSource(true);
      return;
    }
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) setVisibleSource(true);
    });
    observer.observe(video);
    return () => observer.disconnect();
  }, [defer, visibleSource]);
  useEffect(() => {
    const video = ref.current!;
    if (paused || matchMedia("(prefers-reduced-motion: reduce)").matches) {
      video.pause();
      return;
    }
    let visible = true;
    function update() {
      if (visible && !document.hidden && visibleSource) void video.play().catch(() => {});
      else video.pause();
    }
    const observer =
      typeof IntersectionObserver !== "undefined"
        ? new IntersectionObserver(
            ([entry]) => {
              visible = entry.intersectionRatio >= 0.5;
              update();
            },
            { threshold: 0.5 },
          )
        : null;
    if (observer) observer.observe(video);
    else update();
    document.addEventListener("visibilitychange", update);
    return () => {
      observer?.disconnect();
      document.removeEventListener("visibilitychange", update);
      video.pause();
    };
  }, [paused, src, visibleSource, original]);
  return (
    <video
      ref={ref}
      src={visibleSource ? (original ? fallback : src) : undefined}
      poster={poster}
      onEmptied={onFrame ? () => onFrame(null) : undefined}
      onLoadedData={onFrame ? (event) => onFrame(event.currentTarget) : undefined}
      onPlaying={onFrame ? (event) => onFrame(event.currentTarget) : undefined}
      onError={() => {
        onFrame?.(null);
        if (fallback && src !== fallback) setOriginal(true);
      }}
      muted
      loop
      playsInline
      preload={onFrame && visibleSource ? "auto" : "metadata"}
      className="w-full h-full object-cover"
    />
  );
}
