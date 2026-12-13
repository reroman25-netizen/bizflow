import { useEffect, useState, useRef } from "react";
import {
  Store,
  LayoutGrid,
  ShoppingCart,
  ClipboardList,
  ChevronLeft,
  ChevronRight,
} from "lucide-react";
import { formatKZT } from "@/lib/format";
import { feedback } from "./interaction";
const tabs = [
  ["shop", "Магазин", Store],
  ["catalog", "Каталог", LayoutGrid],
  ["cart", "Корзина", ShoppingCart],
  ["orders", "Заказы", ClipboardList],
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
  return (
    <nav className="store-dock" aria-label="Навигация магазина">
      <div
        aria-hidden
        style={{
          transform:
            "translateX(" + tabs.findIndex((t) => t[0] === tab) * 100 + "%)",
        }}
      />
      {tabs.map(([key, label, Icon]) => (
        <button
          key={key}
          aria-current={tab === key ? "page" : undefined}
          aria-label={
            key === "cart" && count
              ? "Корзина, " + count + ", " + formatKZT(total)
              : label
          }
          onClick={() => {
            feedback();
            select(key);
          }}
        >
          <Icon size={22} strokeWidth={tab === key ? 2.45 : 2} />
          {key === "cart" && count > 0 ? (
            <>
              <b key={count}>{count}</b>
              <span>{formatKZT(total)}</span>
            </>
          ) : (
            label
          )}
        </button>
      ))}
    </nav>
  );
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

export function SlideVideo({ src, paused }: { src: string; paused: boolean }) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const video = ref.current!;
    if (paused || matchMedia("(prefers-reduced-motion: reduce)").matches) {
      video.pause();
      return;
    }
    let visible = true;
    function update() {
      if (visible && !document.hidden) void video.play().catch(() => {});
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
  }, [paused, src]);
  return (
    <video
      ref={ref}
      src={src}
      muted
      loop
      playsInline
      preload="metadata"
      className="w-full h-full object-cover"
    />
  );
}
