"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type PointerEvent } from "react";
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

const slideDuration = 280;
const switchThreshold = 0.22;
type Gesture = {
  id: number;
  x: number;
  y: number;
  origin: number;
  axis?: "x" | "y";
  lastX: number;
  lastAt: number;
  velocity: number;
};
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
      onLoad={() => setPicture({ src: source, ready: true })}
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
  const gesture = useRef<Gesture | null>(null);
  const animation = useRef<Animation | null>(null);
  const offset = useRef(-100 * settledSlot.current);
  const ignoreClick = useRef(false);
  const [active, setActive] = useState(0);
  const [target, setTarget] = useState<number | null>(null);
  const [moving, setMoving] = useState(false);
  const [touching, setTouching] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [visible, setVisible] = useState(false);
  const [decodedVideo, setDecodedVideo] = useState<string>();
  const previewed = useRef(new Set<string>());
  const count = media.length;
  const loop = count > 1 && block.bannerMode !== "single";
  const wrap = useCallback((i: number) => (i + count) % count, [count]);

  const paint = useCallback((position: number) => {
    offset.current = position;
    rail.current!.style.transform = `translate3d(${position}%, 0, 0)`;
  }, []);

  const capture = useCallback((frame: Frame, slideIndex?: number) => {
    const video = frame instanceof HTMLVideoElement;
    if (video && frame.readyState < 2) return;
    const width = video ? frame.videoWidth : frame.naturalWidth;
    const height = video ? frame.videoHeight : frame.naturalHeight;
    if (!width || !height) return;
    const scale = Math.min(1, 860 / Math.max(width, height));
    const slide = frame.closest<HTMLElement>(".banner-slide");
    const index = slideIndex ?? slide?.dataset.index;
    const copies = video && index !== undefined
      ? rail.current?.querySelectorAll<HTMLCanvasElement>(`[data-frame="${index}"]`) : [];
    if (video && slide) setDecodedVideo(frame.currentSrc);
    // Retain decoded frames with each copy of their slide, including at the loop seam.
    for (const canvas of [slide ? backdrop.current : null, ...Array.from(copies ?? [])]) {
      const context = canvas?.getContext("2d");
      if (!canvas || !context) continue;
      canvas.width = Math.max(1, Math.round(width * scale));
      canvas.height = Math.max(1, Math.round(height * scale));
      context.drawImage(frame, 0, 0, canvas.width, canvas.height);
      canvas.dataset.ready = "true";
    }
  }, []);

  const interrupt = useCallback(() => {
    const track = rail.current!;
    if (!animation.current) return;
    const transform = getComputedStyle(track).transform;
    const current = transform === "none" || !track.clientWidth
      ? offset.current : new DOMMatrixReadOnly(transform).m41 / track.clientWidth * 100;
    animation.current.cancel();
    animation.current = null;
    paint(current);
  }, [paint]);

  const go = useCallback((slot: number) => {
    const track = rail.current;
    if (!track || !loop) return;
    interrupt();
    const index = wrap(slot - 1);
    const destination = -slot * 100;
    const from = offset.current;
    const settle = () => {
      settledSlot.current = index + 1;
      paint(-settledSlot.current * 100);
      setActive(index);
      setTarget(null);
      setMoving(false);
    };
    if (Math.abs(from - destination) < 0.5 || matchMedia("(prefers-reduced-motion: reduce)").matches) {
      settle();
      return;
    }
    setMoving(true);
    setTarget(index);
    const transition = track.animate(
      [{ transform: `translate3d(${from}%, 0, 0)` }, { transform: `translate3d(${destination}%, 0, 0)` }],
      { duration: slideDuration, easing: "cubic-bezier(.2,.75,.25,1)", fill: "forwards" },
    );
    animation.current = transition;
    transition.onfinish = () => {
      if (animation.current !== transition) return;
      animation.current = null;
      settle();
      transition.cancel();
    };
  }, [interrupt, loop, paint, wrap]);

  useLayoutEffect(() => {
    paint(-settledSlot.current * 100);
    return () => animation.current?.cancel();
  }, [paint]);

  useEffect(() => {
    if (typeof IntersectionObserver === "undefined") {
      setVisible(true);
      return;
    }
    const observer = new IntersectionObserver(([entry]) => setVisible(entry.intersectionRatio >= 0.5), { threshold: 0.5 });
    observer.observe(rail.current!.parentElement!);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!loop || !block.autoplay || !visible || paused || moving || touching || hovered) return;
    let timer: ReturnType<typeof setTimeout>;
    function schedule() {
      clearTimeout(timer);
      if (!document.hidden && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
        timer = setTimeout(() => {
          if (!animation.current && !gesture.current) go(settledSlot.current + 1);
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

  // Prepare one legacy neighbor after the current image is available. Once a
  // frame is decoded, release the temporary player and retain only its canvas.
  const nextIndex = wrap(active + 1);
  const next = media[nextIndex];
  const current = media[active];
  const currentReady = !current.video ||
    Boolean(decodedVideo && (decodedVideo === current.optimized?.video || decodedVideo === current.video));
  const previewSource = next.video && !next.optimized?.poster && !next.image
    ? (next.optimized?.video ?? next.video) : undefined;
  useEffect(() => {
    if (!loop || !visible || paused || moving || touching || !currentReady || !previewSource ||
        previewed.current.has(previewSource)) return;
    if (rail.current?.querySelector(`[data-frame="${nextIndex}"][data-ready]`)) return;

    const preview = document.createElement("video");
    preview.muted = true;
    preview.playsInline = true;
    preview.preload = "auto";
    let timeout: ReturnType<typeof setTimeout>;
    function release() {
      clearTimeout(timeout);
      preview.removeEventListener("loadeddata", frameReady);
      preview.removeAttribute("src");
      preview.load();
    }
    function frameReady() {
      capture(preview, nextIndex);
      release();
    }
    const begin = setTimeout(() => {
      if (document.hidden || gesture.current || animation.current) return;
      previewed.current.add(previewSource);
      preview.addEventListener("loadeddata", frameReady, { once: true });
      preview.src = previewSource;
      timeout = setTimeout(release, 2500);
    }, 220);
    return () => {
      clearTimeout(begin);
      if (preview.hasAttribute("src")) release();
    };
  }, [capture, currentReady, loop, moving, nextIndex, paused, previewSource, touching, visible]);

  function startGesture(event: PointerEvent<HTMLDivElement>) {
    ignoreClick.current = false;
    if (!loop || !event.isPrimary || event.pointerType === "mouse") return;
    gesture.current = {
      id: event.pointerId, x: event.clientX, y: event.clientY, origin: offset.current,
      lastX: event.clientX, lastAt: performance.now(), velocity: 0,
    };
    setTouching(true);
  }

  function drag(event: PointerEvent<HTMLDivElement>) {
    const current = gesture.current;
    const width = event.currentTarget.clientWidth;
    if (!current || current.id !== event.pointerId || current.axis === "y" || !width) return;
    const x = event.clientX - current.x;
    const y = event.clientY - current.y;
    if (!current.axis) {
      if (Math.max(Math.abs(x), Math.abs(y)) < 8) return;
      current.axis = Math.abs(x) > Math.abs(y) ? "x" : "y";
      if (current.axis === "y") return;
      const video = rail.current?.children[settledSlot.current]?.querySelector<HTMLVideoElement>(".banner-video[data-ready] video");
      if (video) capture(video);
      interrupt();
      current.origin = offset.current;
      event.currentTarget.setPointerCapture(event.pointerId);
      setMoving(true);
    }
    const now = performance.now();
    if (now > current.lastAt) current.velocity = (event.clientX - current.lastX) / (now - current.lastAt);
    current.lastX = event.clientX;
    current.lastAt = now;
    const center = Math.round(current.origin / 100) * 100;
    const min = Math.max(-(count + 1) * 100, center - 100);
    const max = Math.min(0, center + 100);
    paint(Math.min(max, Math.max(min, current.origin + x / width * 100)));
  }

  function finishGesture(event: PointerEvent<HTMLDivElement>, cancelled = false) {
    const current = gesture.current;
    if (!current || current.id !== event.pointerId) return;
    gesture.current = null;
    setTouching(false);
    if (current.axis !== "x") return;
    ignoreClick.current = true;
    const width = event.currentTarget.clientWidth;
    const travel = event.clientX - current.x;
    const fast = performance.now() - current.lastAt < 90 && Math.abs(current.velocity) > 0.45 &&
      Math.sign(current.velocity) === Math.sign(travel) && Math.abs(travel) > 14;
    const origin = Math.round(-current.origin / 100);
    const advance = !cancelled && (Math.abs(travel) >= width * switchThreshold || fast);
    go(Math.min(count + 1, Math.max(0, origin - (advance ? Math.sign(travel) : 0))));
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
          onPointerDown={startGesture}
          onPointerMove={drag}
          onPointerUp={(event) => finishGesture(event)}
          onPointerCancel={(event) => finishGesture(event, true)}
          onLostPointerCapture={(event) => { if (event.target === event.currentTarget) finishGesture(event, true); }}
        >
          {slots.map((index, slot) => {
            const item = media[index];
            const current = index === active && slot === (loop ? active + 1 : 0);
            const prepare = current || (loop && (index === wrap(active - 1) || index === wrap(active + 1) || index === target));
            return (
              <button
                key={slot}
                type="button"
                data-index={index}
                className="image-button banner-slide"
                tabIndex={current ? 0 : -1}
                aria-hidden={!current || undefined}
                aria-label={item.video ? "Воспроизвести: " + item.name : item.name}
                onClick={(event) => {
                  if (ignoreClick.current && event.detail !== 0) {
                    ignoreClick.current = false;
                    return;
                  }
                  if (current && !moving) open(item);
                }}
              >
                {item.video && <canvas key={item.optimized?.video ?? item.video} data-frame={index} width={0} height={0} className="banner-frame" aria-hidden="true" />}
                <Artwork media={item} prepare={prepare} active={current} priority={priority && current && index === 0} capture={capture} />
                {current && item.video && (
                  <Video key={item.optimized?.video ?? item.video} media={{ ...item, video: item.video }}
                    paused={Boolean(paused) || !block.autoplay || moving || !visible} capture={capture} />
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
