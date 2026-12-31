"use client";
import React, {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type CSSProperties,
} from "react";
import {
  Heart,
  Plus,
  Minus,
  ChevronRight,
  ChevronDown,
  Play,
  ShoppingBag,
  Instagram,
  Send,
  Music2,
  MessageCircle,
  Phone,
  MapPin,
  Clock,
  Share2,
  LayoutGrid,
  X,
} from "lucide-react";
import { lockPageScroll, trackOverlayViewport } from "@/components/ui/overlayViewport";
import type { MediaVariants } from "@/lib/appMedia.server";
import { SlideVideo } from "@/components/storefront/Controls";
import {
  type Block,
  type Catalog,
  type Product,
  type Service,
  type Media,
  type Variant,
  serviceAction,
  type StoreSettings,
  money,
} from "./model";
export type Actions = {
  openProduct: (p: Product) => void;
  openService: (s: Service) => void;
  add: (p: Product, v?: Variant, quantity?: number) => void;
  toggleFavorite: (id: string) => void;
  favorites: string[];
  quantity: (id: string) => number;
  change: (id: string, delta: number) => void;
  category: (id: string) => void;
  all: (b: Block) => void;
  media: (m: Media) => void;
  notice: (s: string) => void;
  preview?: boolean;
  share?: () => void;
};
const ratio = (r: string) => r.replace(":", " / ");
const loadedThumbnails = new Set<string>();
function ResponsiveImage({ src, optimized, alt, large, priority, sizes, retryable }: {
  src: string;
  optimized?: MediaVariants;
  alt: string;
  large: boolean;
  priority?: "high" | "eager";
  sizes: string;
  retryable: boolean;
}) {
  const [original, useOriginal] = useState(false);
  const [attempt, retry] = useState(0);
  const [failed, fail] = useState(false);
  const [ready, setReady] = useState(false);
  const variant = original ? undefined : large ? optimized?.large ?? optimized?.small : optimized?.small;
  const thumbnail = optimized?.small?.url;
  const preview = large && !ready && thumbnail && variant?.url !== thumbnail && loadedThumbnails.has(thumbnail);
  const source = variant?.url ?? src;
  const refreshed = attempt ? source + (source.includes("?") ? "&" : "?") + "retry=" + attempt : source;
  const choices = large && optimized?.small && variant && optimized.small.width < variant.width
    ? [optimized.small, variant] : variant ? [variant] : [];
  return (
    <>
      {preview && <img className="photo-preview" alt="" aria-hidden="true" src={thumbnail} />}
      {failed ? (retryable ? (
        <button className="photo-retry" type="button" onClick={(event) => {
          event.stopPropagation();
          retry((count) => count + 1);
          fail(false);
        }}>Повторить загрузку фото</button>
      ) : <span>Не удалось загрузить фото</span>) : (
        <img
          className={preview ? "photo-upgrade" : undefined}
          src={refreshed}
          srcSet={choices.length && !attempt ? choices.map(({url, width}) => `${url} ${width}w`).join(", ") : undefined}
          sizes={variant && !attempt ? sizes : undefined}
          alt={alt}
          loading={priority ? "eager" : "lazy"}
          fetchPriority={priority === "high" ? "high" : undefined}
          onLoad={(event) => {
            setReady(true);
            if (thumbnail && event.currentTarget.currentSrc === new URL(thumbnail, location.href).href) {
              if (loadedThumbnails.size >= 128) loadedThumbnails.delete(loadedThumbnails.values().next().value!);
              loadedThumbnails.add(thumbnail);
            }
          }}
          onError={() => {
            if (variant) useOriginal(true);
            else fail(true);
          }}
        />
      )}
    </>
  );
}

export function Photo({
  src, video, optimized, autoplay = false, aspect = "1:1", alt = "",
  large = false, priority, retryable = false, sizes = "(max-width: 430px) 50vw, 215px",
}: {
  src?: string;
  video?: string;
  optimized?: MediaVariants;
  autoplay?: boolean;
  aspect?: string;
  alt?: string;
  large?: boolean;
  retryable?: boolean;
  priority?: "high" | "eager";
  sizes?: string;
}) {
  return (
    <div className="photo" style={{ aspectRatio: ratio(aspect) }}>
      {video ? <SlideVideo key={video} src={optimized?.video ?? video} fallback={video}
        poster={optimized?.poster} paused={!autoplay} defer />
        : src ? <ResponsiveImage key={src} src={src} optimized={optimized} alt={alt} large={large}
          priority={priority} sizes={sizes} retryable={retryable} /> : <span>Нет фото</span>}
    </div>
  );
}
export function ProductCard({
  p,
  b,
  a,
  settings,
  service,
  priority,
}: {
  p: Product;
  b: Block;
  a: Actions;
  settings: StoreSettings;
  service?: Service;
  priority?: "high" | "eager";
}) {
  const price = p.variants?.length
    ? Math.min(
        ...p.variants.filter((v) => v.available !== false).map((v) => v.price),
      )
    : p.price;
  const shown = Number.isFinite(price) ? price : p.price;
  const old = p.variants?.length
    ? p.variants.find((v) => v.price === shown && v.available !== false)
        ?.oldPrice
    : p.oldPrice;
  const q = a.quantity(p.id);
  const open = () => (service ? a.openService(service) : a.openProduct(p));
  const disabled =
    p.available === false ||
    (!!p.variants?.length && !p.variants.some((v) => v.available !== false));
  const action = () =>
    service ? open() : p.variants?.length ? open() : a.add(p);
  return (
    <article
      className={"item-card " + (b.layout === "list" ? "horizontal" : "")}
      style={
        {
          background: (b.cardSurface ?? b.surface) === "none" ? "transparent" : "white",
          "--radius": b.radius + "px",
        } as CSSProperties
      }
    >
      <div className="image-wrap">
        <Photo
          src={p.images[0]}
          optimized={p.optimized?.[p.images[0]]}
          priority={priority}
          large={b.size === "L"}
          sizes={b.layout === "list" ? "105px" : b.layout === "rail"
            ? ({ S: 108, M: service ? 166 : 150, L: 260 }[b.size]) + "px"
            : b.size === "L" ? "(max-width: 430px) 100vw, 430px"
            : b.size === "S" ? "(max-width: 430px) 33vw, 143px" : undefined}
          retryable
          aspect={b.layout === "list" ? "1:1" : b.ratio}
          alt={p.name}
        />
        <button className="image-button photo-open" onClick={open} aria-label={p.name} />
        {old && old > shown ? (
          <span className="discount">
            −{Math.round(100 * (1 - shown / old))}%
          </span>
        ) : null}
        {b.favorite !== false && (
          <button
            className="favorite"
            aria-label="Избранное"
            onClick={() => a.toggleFavorite(p.id)}
          >
            <Heart
              size={16}
              fill={a.favorites.includes(p.id) ? "#DB4545" : "none"}
              color={a.favorites.includes(p.id) ? "#DB4545" : "#202124"}
            />
          </button>
        )}
      </div>
      <div className="item-body">
        <div className="price">
          {service?.priceMode === "from" || p.variants?.length ? "от " : ""}
          {money(shown)} {old && old > shown ? <del>{money(old)}</del> : null}
        </div>
        <button className="item-title" onClick={open}>
          {p.name}
        </button>
        {b.description !== false && (
          <div className="muted clamp">{p.description}</div>
        )}
        {service && b.duration !== false && (
          <small className="muted">
            <Clock size={12} /> {service.duration}
          </small>
        )}
        <div className="grow" />
        {!service && !p.variants?.length && q > 0 ? (
          <div className="stepper">
            <button aria-label="Уменьшить" onClick={() => a.change(p.id, -1)}>
              <Minus size={16} />
            </button>
            {q}
            <button aria-label="Увеличить" onClick={() => a.change(p.id, 1)}>
              <Plus size={16} />
            </button>
          </div>
        ) : (
          <button
            className="cta"
            aria-label={
              service ? serviceAction(service) : "В корзину: " + p.name
            }
            disabled={disabled}
            style={{
              background: service
                ? (b.accent ?? "#202124")
                : (b.accent ?? settings.accent),
            }}
            onClick={action}
          >
            {disabled ? (
              "Недоступно"
            ) : service ? (
              serviceAction(service)
            ) : (
              <Plus size={20} />
            )}
          </button>
        )}
      </div>
    </article>
  );
}
export function ProductDetails({
  p,
  service,
  close,
  a,
  settings,
  companyName,
}: {
  p: Product;
  service?: Service;
  close: () => void;
  a: Actions;
  settings: StoreSettings;
  companyName: string;
}) {
  const [v, setV] = useState<string | undefined>(
    p.variants?.find((v) => v.available !== false)?.id,
  );
  const [photo, setPhoto] = useState(0);
  const [q, setQ] = useState(1);
  const chosen = p.variants?.find((x) => x.id === v);
  const price = chosen?.price ?? p.price;
  const old =
    chosen?.oldPrice ?? (!p.variants?.length ? p.oldPrice : undefined);
  const photos = chosen?.image ? [chosen.image, ...p.images] : p.images;
  const disabled =
    p.available === false ||
    (!!p.variants?.length && (!chosen || chosen.available === false));
  return (
    <Sheet close={close} full>
      <div className="details-photo">
        <Photo src={photos[photo] ?? photos[0]} optimized={p.optimized?.[photos[photo] ?? photos[0]]}
          alt={p.name} large retryable priority="high" sizes="(max-width: 430px) 100vw, 430px" />
        <div className="dots">
          {photos.map((_, i) => (
            <button
              key={i}
              className={i === photo ? "active" : ""}
              aria-label={"Фото " + (i + 1)}
              onClick={() => setPhoto(i)}
            />
          ))}
        </div>
        <button
          className="favorite"
          aria-label="Избранное"
          onClick={() => a.toggleFavorite(p.id)}
        >
          <Heart fill={a.favorites.includes(p.id) ? "#DB4545" : "none"} />
        </button>
      </div>
      <div className="detail-content">
        <div className="detail-price">
          {service?.priceMode === "from" ? "от " : ""}
          {money(price)} {old && old > price ? <del>{money(old)}</del> : null}
        </div>
        <h2>{p.name}</h2>
        <small className="muted">{companyName}</small>
        <div className="muted">{p.description}</div>
        {p.variants?.length ? (
          <>
            <h3>Выберите вариант</h3>
            <div className="pills">
              {p.variants.map((x) => (
                <button
                  key={x.id}
                  disabled={x.available === false}
                  className={v === x.id ? "selected" : ""}
                  onClick={() => {
                    setV(x.id);
                    setPhoto(0);
                  }}
                >
                  {x.label}
                </button>
              ))}
            </div>
          </>
        ) : null}
        {service && <p>{service.duration}</p>}
      </div>
      <footer className="detail-footer">
        {!service && (
          <div className="stepper">
            <button
              onClick={() => setQ(Math.max(1, q - 1))}
              aria-label="Уменьшить"
            >
              <Minus />
            </button>
            {q}
            <button onClick={() => setQ(q + 1)} aria-label="Увеличить">
              <Plus />
            </button>
          </div>
        )}
        {service?.action !== "details" && (
          <button
            className="cta"
            style={{ background: service ? "#202124" : settings.accent }}
            disabled={disabled}
            onClick={() => {
              if (!service || service.action === "buy") a.add(p, chosen, q);
              else a.notice("Действие недоступно");
              close();
            }}
          >
            {service
              ? "Продолжить · " + money(price)
              : money(price * q) + " · В корзину"}
          </button>
        )}
      </footer>
    </Sheet>
  );
}
export function Sheet({
  children,
  close,
  full = false,
  title,
}: {
  children: ReactNode;
  title?: string;
  close: () => void;
  full?: boolean;
}) {
  const overlay = useRef<HTMLDivElement>(null);
  const sheet = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const trigger = document.activeElement;
    const unlock = lockPageScroll();
    const untrack = trackOverlayViewport(overlay.current!);
    sheet.current?.focus({ preventScroll: true });
    return () => {
      untrack();
      unlock();
      if (trigger instanceof HTMLElement && trigger.isConnected)
        trigger.focus({ preventScroll: true });
    };
  }, []);
  useEffect(() => {
    const f = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    window.addEventListener("keydown", f);
    return () => window.removeEventListener("keydown", f);
  }, [close]);
  return (
    <div ref={overlay} className="overlay" onClick={close}>
      <section
        ref={sheet}
        tabIndex={-1}
        className={"sheet " + (full ? "full" : "")}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sheet-top">
          <span className="handle" />
          <button aria-label="Закрыть" onClick={close}>
            <ChevronDown />
          </button>
        </div>
        {children}
      </section>
    </div>
  );
}
function Banner({ b, media, a, priority }: { b: Block; media: Media[]; a: Actions; priority?: boolean }) {
  const [index, setIndex] = useState(0);
  const [hovered, setHovered] = useState(false);
  const [touching, setTouching] = useState(false);
  const touch = useRef<{ id: number; x: number; y: number } | null>(null);
  const ignoreClick = useRef(false);
  const count = media.length;
  const carousel = count > 1 && b.bannerMode !== "single";
  useEffect(() => {
    if (!b.autoplay || hovered || touching || !carousel) return;
    const timer = setInterval(
      () => setIndex((i) => (i + 1) % count),
      (b.interval ?? 5) * 1000,
    );
    return () => clearInterval(timer);
  }, [b.autoplay, b.interval, carousel, count, hovered, touching]);

  if (!count) return null;
  const m = media[index % count];
  return (
    <div
      onPointerEnter={(event) => { if (event.pointerType === "mouse") setHovered(true); }}
      onPointerLeave={(event) => { if (event.pointerType === "mouse") setHovered(false); }}
    >
      <button
        className={carousel ? "image-button banner-swipe" : "image-button"}
        aria-label={m.video ? "Воспроизвести: " + m.name : undefined}
        onPointerDown={(event) => {
          ignoreClick.current = false;
          if (!carousel || event.pointerType !== "touch" || !event.isPrimary) return;
          touch.current = { id: event.pointerId, x: event.clientX, y: event.clientY };
          setTouching(true);
        }}
        onPointerCancel={(event) => {
          if (touch.current?.id !== event.pointerId) return;
          touch.current = null;
          setTouching(false);
        }}
        onPointerUp={(event) => {
          const start = touch.current;
          if (!start || start.id !== event.pointerId) return;
          touch.current = null;
          setTouching(false);
          const x = event.clientX - start.x;
          const y = event.clientY - start.y;
          if (!carousel || Math.abs(x) < 36 || Math.abs(x) <= Math.abs(y)) return;
          ignoreClick.current = true;
          const direction = x < 0 ? 1 : -1;
          setIndex((i) => (i + direction + count) % count);
        }}
        onClick={(event) => {
          if (ignoreClick.current && event.detail !== 0) {
            ignoreClick.current = false;
            return;
          }
          a.media(m);
        }}
      >
        <Photo src={m.image} video={m.video} optimized={m.optimized} autoplay={b.autoplay} aspect={b.ratio} alt={m.name}
          sizes="(max-width: 430px) 100vw, 430px" priority={priority && index === 0 ? "high" : undefined} />
      </button>
      {b.indicator && carousel && (
        <div className="dots">
          {media.map((x, i) => (
            <button
              key={x.id}
              aria-label={"Слайд " + (i + 1)}
              className={i === index % count ? "active" : ""}
              onClick={() => setIndex(i)}
            />
          ))}
        </div>
      )}
    </div>
  );
}
const socialIcons: Record<string, typeof Instagram> = {
  instagram: Instagram,
  send: Send,
  music: Music2,
  message: MessageCircle,
};
export function BlockView({
  b,
  c,
  a,
  settings,
  priority,
}: {
  b: Block;
  c: Catalog;
  a: Actions;
  settings: StoreSettings;
  priority?: boolean;
}) {
  const selected = <T extends { id: string }>(items: T[]) =>
    b.ids
      .map((id) => items.find((x) => x.id === id))
      .filter((x): x is T => !!x);
  const style = {
    "--radius": b.radius + "px",
    "--gap": b.gap + "px",
  } as CSSProperties;
  return (
    <section className="block" style={style} data-kind={b.kind}>
      {((b.kind !== "info" && b.title) || b.showAll) && (
        <header className="block-title">
          {b.kind !== "info" && b.title && (
            <h3 style={{ fontSize: b.headingSize ?? 16 }}>{b.title}</h3>
          )}
          {b.showAll && (
            <button className="all" onClick={() => a.all(b)}>
              Все <ChevronRight size={14} />
            </button>
          )}
        </header>
      )}
      {b.kind === "banner" ? (
        <Banner b={b} media={selected(c.media)} a={a} priority={priority} />
      ) : b.kind === "product" || b.kind === "service" ? (
        <div
          className={`collection ${b.layout} size-${b.size} ${b.kind === "service" ? "services" : ""}`}
        >
          {(b.kind === "product"
            ? selected(c.products)
            : selected(c.services)
          ).map((p, index) => (
            <ProductCard
              key={p.id}
              p={p}
              b={b}
              a={a}
              settings={settings}
              service={b.kind === "service" ? (p as Service) : undefined}
              priority={priority && index < 2 ? (index === 0 ? "high" : "eager") : undefined}
            />
          ))}
        </div>
      ) : b.kind === "category" ? (
        <div className={"categories " + b.layout}>
          {selected(c.categories).map((cat) => (
            <button
              key={cat.id}
              onClick={() => a.category(cat.id)}
              style={{ width: b.categorySize ?? 64 }}
            >
              {b.categoryStyle !== "text" && (
                <Photo src={cat.image} optimized={cat.optimized} alt={cat.name} sizes={(b.categorySize ?? 64) + "px"} />
              )}
              <span>{cat.name}</span>
            </button>
          ))}
        </div>
      ) : b.kind === "media" ? (
        <div className={`collection ${b.layout} size-${b.size} media`}>
          {selected(c.media).map((m) => (
            <div key={m.id}>
              <button className="media-tile" aria-label={m.video ? "Воспроизвести: " + m.name : undefined}
                onClick={() => a.media(m)}>
                <Photo src={m.image} video={m.image ? undefined : m.video} optimized={m.optimized} aspect={b.ratio} alt={m.name} />
                {b.mode === "video" && b.play !== false && (
                  <span className="play">
                    <Play fill="white" size={18} />
                  </span>
                )}
                {b.mode === "video" && m.duration && (
                  <span className="duration">{m.duration}</span>
                )}
                {b.linked && (m.productIds?.length || m.serviceIds?.length) ? (
                  <span className="linked">
                    <ShoppingBag size={14} />
                  </span>
                ) : null}
              </button>
              {b.labels && <small>{m.name}</small>}
            </div>
          ))}
        </div>
      ) : b.kind === "social" ? (
        <div
          className={`socials ${b.layout}`}
          style={{ justifyContent: b.align === "center" ? "center" : "start" }}
        >
          {selected(c.socials).map((s) => {
            const Icon = socialIcons[s.icon] ?? MessageCircle;
            return (
              <button
                key={s.id}
                onClick={() => {
                  if (s.url && !a.preview && /^https:\/\//i.test(s.url))
                    window.open(s.url, "_blank", "noopener,noreferrer");
                  else a.notice("Демо-ссылка: " + s.name);
                }}
              >
                <span
                  className="social-icon"
                  style={{
                    width: b.socialSize,
                    height: b.socialSize,
                    background:
                      b.socialStyle === "brand"
                        ? s.color
                        : b.socialStyle === "outline"
                          ? "transparent"
                          : "#f1f1f3",
                    color:
                      b.socialStyle === "brand"
                        ? "white"
                        : b.brandColors
                          ? s.color
                          : "#202124",
                  }}
                >
                  <Icon size={24} />
                </span>
                {b.labels && <small>{s.name}</small>}
              </button>
            );
          })}
        </div>
      ) : (
        <div
          className="info"
          style={{ background: b.surface === "none" ? "transparent" : "white" }}
        >
          {b.cover && <Photo src={c.company.image} aspect="16:9" />}
          <div className="company-row">
            {b.logo && (
              <span className="logo">
                {c.company.logoImage ? (
                  <img src={c.company.logoImage} alt="" />
                ) : (
                  c.company.logo
                )}
              </span>
            )}
            <div>
              <strong>{c.company.name}</strong>
              <small className="muted">{c.company.subtitle}</small>
            </div>
          </div>
          {b.description && <p>{c.company.description}</p>}
          {b.address && (
            <div className="info-row">
              <MapPin size={16} />
              {c.company.address}
            </div>
          )}
          {b.hours && (
            <div className="info-row">
              <Clock size={16} />
              {c.company.hours}
            </div>
          )}
          {b.contacts && (
            <div className="info-actions">
              {[
                { I: Phone, n: "Позвонить" },
                { I: MessageCircle, n: "Написать" },
                { I: Share2, n: "Поделиться" },
              ].map(({ I, n }) => (
                <button
                  key={n}
                  disabled={
                    !a.preview &&
                    (n === "Позвонить"
                      ? !c.company.phone
                      : n === "Написать"
                        ? !c.company.messageUrl
                        : !a.share)
                  }
                  onClick={() => {
                    if (a.preview) return a.notice("Демо: " + n);
                    if (
                      n === "Позвонить" &&
                      /^\+?[0-9 ()-]{7,20}$/.test(c.company.phone ?? "")
                    )
                      window.location.href =
                        "tel:" + c.company.phone?.replace(/[^+0-9]/g, "");
                    if (
                      n === "Написать" &&
                      /^https:\/\//i.test(c.company.messageUrl ?? "")
                    )
                      window.open(
                        c.company.messageUrl,
                        "_blank",
                        "noopener,noreferrer",
                      );
                    if (n === "Поделиться") a.share?.();
                  }}
                >
                  <I size={19} />
                  {n}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
