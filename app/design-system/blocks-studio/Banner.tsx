"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { SlideVideo } from "@/components/storefront/Controls";
import type { Block, Media } from "./model";

type Picture = { src: string; ready: boolean };
type Frame = HTMLImageElement | HTMLVideoElement;
type Props = {
  block: Block;
  media: Media[];
  open: (media: Media) => void;
  priority?: boolean;
  paused?: boolean;
};

const quietMs = 140;
const sizes = "(max-width: 430px) 100vw, 430px";

function Artwork({ media, prepare, active, priority, capture }: {
  media: Media;
  prepare: boolean;
  active: boolean;
  priority?: boolean;
  capture: (frame: Frame) => void;
}) {
  const image = useRef<HTMLImageElement>(null);
  const [picture, setPicture] = useState<Picture | null>(null);
  const [failed, setFailed] = useState(false);
  const variants = media.video ? undefined : media.optimized;
  const preferred = media.video ? media.optimized?.poster || media.image
    : variants?.small?.url || media.image;
  const source = failed ? media.image : preferred;
  const responsive = !failed && variants?.small && variants.large &&
    variants.small.width < variants.large.width
    ? [variants.small, variants.large].map(({ url, width }) => `${url} ${width}w`).join(", ")
    : undefined;
  const ready = picture?.src === source && picture.ready;

  useLayoutEffect(() => {
    if (active && ready && image.current) capture(image.current);
  }, [active, ready, capture]);

  if ((!prepare && !ready) || !source) return null;
  return (
    <img
      ref={image}
      className="banner-artwork"
      data-ready={ready || undefined}
      src={source}
      srcSet={responsive}
      sizes={responsive ? sizes : undefined}
      alt={media.video ? "" : media.name}
      fetchPriority={priority ? "high" : undefined}
      draggable={false}
      onLoad={(event) => {
        setPicture({ src: source, ready: true });
        if (active) capture(event.currentTarget);
      }}
      onError={() => {
        setPicture({ src: source, ready: false });
        if (source !== media.image) setFailed(true);
      }}
    />
  );
}

function Video({ media, paused, capture }: {
  media: Media & { video: string };
  paused: boolean;
  capture: (frame: Frame) => void;
}) {
  const [ready, setReady] = useState(false);
  return (
    <div className="banner-video" data-ready={ready || undefined}>
      <SlideVideo
        src={media.optimized?.video ?? media.video}
        fallback={media.video}
        paused={paused}
        defer
        onFrame={(frame) => {
          setReady(Boolean(frame));
          if (frame) capture(frame);
        }}
      />
    </div>
  );
}

function Track({ block, media, open, priority, paused }: Props) {
  const rail = useRef<HTMLDivElement>(null);
  const backdrop = useRef<HTMLCanvasElement>(null);
  const settledSlot = useRef(block.bannerMode === "single" || media.length === 1 ? 0 : 1);
  const lastWidth = useRef(0);
  const settleTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const touch = useRef<{ scrollLeft: number; dragged: boolean } | null>(null);
  const ignoreClick = useRef(false);
  const motion = useRef(false);
  const [active, setActive] = useState(0);
  const [target, setTarget] = useState<number | null>(null);
  const [moving, setMoving] = useState(false);
  const [touching, setTouching] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [visible, setVisible] = useState(false);
  const count = media.length;
  const loop = count > 1 && block.bannerMode !== "single";
  const wrap = useCallback((i: number) => (i + count) % count, [count]);

  // Keep the last painted frame behind the rail while a cold image or legacy
  // video has no picture. The canvas is display-only, including for cross-origin media.
  const capture = useCallback((frame: Frame) => {
    const canvas = backdrop.current;
    if (!canvas) return;
    if (frame instanceof HTMLVideoElement && frame.readyState < 2) return;
    const width = frame instanceof HTMLVideoElement ? frame.videoWidth : frame.naturalWidth;
    const height = frame instanceof HTMLVideoElement ? frame.videoHeight : frame.naturalHeight;
    if (!width || !height) return;
    const scale = Math.min(1, 860 / Math.max(width, height));
    const context = canvas.getContext("2d");
    if (!context) return;
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    context.drawImage(frame, 0, 0, canvas.width, canvas.height);
  }, []);

  const startMotion = useCallback(() => {
    if (motion.current) return;
    const slide = rail.current?.children[settledSlot.current];
    const frame = slide?.querySelector<HTMLVideoElement>(".banner-video[data-ready] video") ??
      slide?.querySelector<HTMLImageElement>(".banner-artwork[data-ready]");
    if (frame) capture(frame);
    motion.current = true;
    setMoving(true);
  }, [capture]);

  const settle = useCallback(() => {
    if (touch.current) return;
    const track = rail.current;
    if (!track || !track.clientWidth) return;
    const slot = loop ? Math.max(0, Math.min(count + 1, Math.round(track.scrollLeft / track.clientWidth))) : 0;
    const index = loop ? wrap(slot - 1) : 0;
    settledSlot.current = loop ? index + 1 : 0;
    const snappedLeft = settledSlot.current * track.clientWidth;
    if (Math.abs(track.scrollLeft - snappedLeft) > 1) track.scrollLeft = snappedLeft;
    motion.current = false;
    setActive(index);
    setTarget(null);
    setMoving(false);
  }, [count, loop, wrap]);

  const scheduleSettle = useCallback(() => {
    clearTimeout(settleTimer.current);
    settleTimer.current = setTimeout(settle, quietMs);
  }, [settle]);

  useLayoutEffect(() => {
    const track = rail.current!;
    const align = () => {
      const width = track.clientWidth;
      if (!width || width === lastWidth.current) return;
      lastWidth.current = width;
      track.scrollLeft = settledSlot.current * width;
    };
    align();
    const resize = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(align);
    resize?.observe(track);
    return () => resize?.disconnect();
  }, []);

  useEffect(() => {
    const track = rail.current!;
    const end = () => {
      clearTimeout(settleTimer.current);
      settle();
    };
    track.addEventListener("scrollend", end);
    return () => {
      track.removeEventListener("scrollend", end);
      clearTimeout(settleTimer.current);
    };
  }, [settle]);

  useEffect(() => {
    if (typeof IntersectionObserver === "undefined") {
      setVisible(true);
      return;
    }
    const observer = new IntersectionObserver(([entry]) => setVisible(entry.intersectionRatio >= 0.5), { threshold: 0.5 });
    observer.observe(rail.current!);
    return () => observer.disconnect();
  }, []);

  const go = useCallback((slot: number) => {
    const track = rail.current;
    if (!track || touch.current || !track.clientWidth || (slot === settledSlot.current && !motion.current)) return;
    startMotion();
    setTarget(wrap(slot - 1));
    track.scrollTo({
      left: slot * track.clientWidth,
      behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth",
    });
    scheduleSettle();
  }, [scheduleSettle, startMotion, wrap]);

  useEffect(() => {
    if (!loop || !block.autoplay || !visible || paused || moving || touching || hovered) return;
    let timer: ReturnType<typeof setTimeout>;
    function schedule() {
      clearTimeout(timer);
      if (!document.hidden && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
        timer = setTimeout(() => {
          if (!motion.current && !touch.current) go(settledSlot.current + 1);
        }, (block.interval ?? 5) * 1000);
      }
    }
    schedule();
    document.addEventListener("visibilitychange", schedule);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", schedule);
    };
  }, [block.autoplay, block.interval, go, hovered, loop, moving, paused, touching, visible, active]);

  function endTouch() {
    if (!touch.current) return;
    ignoreClick.current = touch.current.dragged;
    touch.current = null;
    setTouching(false);
    if (motion.current) scheduleSettle();
  }

  const slots = loop ? [count - 1, ...media.map((_, i) => i), 0] : [0];
  return (
    <div
      onPointerEnter={(event) => { if (event.pointerType === "mouse") setHovered(true); }}
      onPointerLeave={(event) => { if (event.pointerType === "mouse") setHovered(false); }}
    >
      <div className="photo banner-window" style={{ aspectRatio: block.ratio.replace(":", " / ") }}>
        <canvas ref={backdrop} width={0} height={0} className="banner-backdrop" aria-hidden="true" />
        <div
          ref={rail}
          className={loop ? "banner-rail banner-swipe" : "banner-rail"}
          onPointerDown={() => { ignoreClick.current = false; }}
          onTouchStart={() => {
            if (!loop || touch.current) return;
            touch.current = { scrollLeft: rail.current!.scrollLeft, dragged: false };
            setTouching(true);
          }}
          onTouchEnd={(event) => { if (!event.touches.length) endTouch(); }}
          onTouchCancel={endTouch}
          onScroll={(event) => {
            const track = event.currentTarget;
            if (touch.current && Math.abs(track.scrollLeft - touch.current.scrollLeft) > 5) {
              touch.current.dragged = true;
            }
            if (!motion.current && Math.abs(track.scrollLeft - settledSlot.current * track.clientWidth) < 2) return;
            startMotion();
            scheduleSettle();
          }}
        >
          {slots.map((index, slot) => {
            const item = media[index];
            const current = index === active && slot === (loop ? active + 1 : 0);
            const prepare = current || (loop && (index === wrap(active - 1) || index === wrap(active + 1) || index === target));
            return (
              <button
                key={slot}
                type="button"
                className="image-button banner-slide"
                tabIndex={current ? 0 : -1}
                aria-hidden={!current || undefined}
                aria-label={item.video ? "Воспроизвести: " + item.name : item.name}
                onClick={(event) => {
                  if (ignoreClick.current && event.detail !== 0) {
                    ignoreClick.current = false;
                    return;
                  }
                  if (current && !motion.current) open(item);
                }}
              >
                <Artwork media={item} prepare={prepare} active={current} priority={priority && current && index === 0} capture={capture} />
                {current && item.video && (
                  <Video key={item.optimized?.video ?? item.video} media={{ ...item, video: item.video }}
                    paused={Boolean(paused) || !block.autoplay || moving || touching || !visible} capture={capture} />
                )}
              </button>
            );
          })}
        </div>
      </div>
      {block.indicator && loop && (
        <div className="dots">
          {media.map((item, index) => (
            <button
              key={item.id}
              type="button"
              aria-label={"Слайд " + (index + 1)}
              aria-current={index === active || undefined}
              className={index === active ? "active" : ""}
              onClick={() => go(index + 1)}
            />
          ))}
        </div>
      )}
    </div>
  );
}

export function Banner(props: Props) {
  if (!props.media.length) return null;
  return <Track key={JSON.stringify([props.block.bannerMode, ...props.media.map((item) => item.id)])} {...props} />;
}
