"use client";
import React, {
  useEffect,
  useState,
  useRef,
  type ReactNode,
  type CSSProperties,
} from "react";
import {
  Heart,
  Plus,
  Minus,
  ChevronRight,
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
} from "lucide-react";
import { Sheet as AppSheet } from "@/components/ui/Sheet";
import {
  canBuy,
  serviceAction,
  type Block,
  type Catalog,
  type Product,
  type Service,
  type Media,
  type Variant,
  type StoreSettings,
  money,
} from "./model";
export type Actions = {
  openProduct: (p: Product, block?: Block) => void;
  openService: (s: Service, block?: Block) => void;
  add: (p: Product, v?: Variant, quantity?: number) => void;
  toggleFavorite: (id: string) => void;
  favorites: string[];
  quantity: (id: string) => number;
  change: (id: string, delta: number) => void;
  category: (id: string) => void;
  all: (b: Block) => void;
  media: (m: Media, block?: Block) => void;
  notice: (s: string) => void;
  preview?: boolean;
};
const surfaces = {
  white: "white",
  soft: "var(--ui-soft, #f3f4f6)",
  none: "transparent",
};
const ratio = (r: string) => r.replace(":", " / ");
export function Photo({
  src,
  aspect = "1:1",
  alt = "",
}: {
  src?: string;
  aspect?: string;
  alt?: string;
}) {
  return (
    <div className="photo" style={{ aspectRatio: ratio(aspect) }}>
      {src ? <img src={src} alt={alt} loading="lazy" /> : <span>Нет фото</span>}
    </div>
  );
}
export function ProductCard({
  p,
  b,
  a,
  settings,
  service,
}: {
  p: Product;
  b: Block;
  a: Actions;
  settings: StoreSettings;
  service?: Service;
}) {
  const price = p.variants?.length
    ? Math.min(
        ...p.variants.filter((v) => v.available !== false).map((v) => v.price),
      )
    : p.price;
  const shown = Number.isFinite(price) ? price : p.price;
  const old =
    b.discount === false
      ? undefined
      : p.variants?.length
        ? p.variants.find((v) => v.price === shown && v.available !== false)
            ?.oldPrice
        : p.oldPrice;
  const q = a.quantity(p.id);
  const open = () =>
    service ? a.openService(service, b) : a.openProduct(p, b);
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
          background: surfaces[b.cardSurface ?? "white"],
          "--radius": b.radius + "px",
        } as CSSProperties
      }
    >
      <div className="image-wrap">
        <button className="image-button" onClick={open} aria-label={p.name}>
          <Photo
            src={p.images[0]}
            aspect={b.layout === "list" ? "1:1" : b.ratio}
            alt={p.name}
          />
        </button>
        {old && old > shown ? (
          <span className="discount">
            −{Math.round(100 * (1 - shown / old))}%
          </span>
        ) : null}
        {b.favorite !== false && (
          <button
            className="favorite"
            aria-label={"Избранное: " + p.name}
            aria-pressed={a.favorites.includes(p.id)}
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
              service ? service.action === "details" ? "Подробнее: " + p.name : serviceAction(service) : "В корзину: " + p.name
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
            ) : b.actionStyle === "text" ? (
              "В корзину"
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
  block,
}: {
  p: Product;
  service?: Service;
  close: () => void;
  a: Actions;
  settings: StoreSettings;
  companyName: string;
  block?: Block;
}) {
  const [v, setV] = useState<string>();
  const [photo, setPhoto] = useState(0);
  const [q, setQ] = useState(1);
  const chosen = p.variants?.find((x) => x.id === v);
  const price = chosen?.price ?? p.price;
  const old =
    chosen?.oldPrice ?? (!p.variants?.length ? p.oldPrice : undefined);
  const photos = chosen?.image ? [chosen.image, ...p.images] : p.images;
  const disabled = !canBuy(p, v);
  return (
    <Sheet title={p.name} close={close} full>
      <div className="details-photo">
        <Photo src={photos[photo] ?? photos[0]} alt={p.name} />
        <div className="dots">
          {photos.map((_, i) => (
            <button
              key={i}
              className={i === photo ? "active" : ""}
              aria-label={"Фото " + (i + 1)}
              aria-pressed={i === photo}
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
          {money(price)}{" "}
          {block?.detailsDiscount !== false && old && old > price ? (
            <del>{money(old)}</del>
          ) : null}
        </div>
        <h2>{p.name}</h2>
        {block?.detailsStore !== false && (
          <small className="muted">{companyName}</small>
        )}
        {block?.detailsDescription !== false && (
          <div className="muted">{p.description}</div>
        )}
        {p.variants?.length ? (
          <>
            <h3>Выберите вариант</h3>
            <div className="pills">
              {p.variants.map((x) => (
                <button
                  key={x.id}
                  disabled={x.available === false}
                  aria-pressed={v === x.id}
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
        {service && block?.duration !== false && <p>{service.duration}</p>}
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
        {service?.action !== "details" && <button
          className="cta"
          style={{
            background:
              block?.accent ?? (service ? "#202124" : settings.accent),
          }}
          disabled={disabled}
          onClick={() => {
            if (service && service.action !== "buy")
              a.notice("Действие «" + serviceAction(service) + "» пока недоступно.");
            else a.add(p, chosen, q);
            close();
          }}
        >
          {service
            ? serviceAction(service) + " · " + money(price)
            : money(price * q) + " · В корзину"}
        </button>}
      </footer>
    </Sheet>
  );
}
export function Sheet({
  children,
  close,
  title,
  full = false,
  confirmation = false,
}: {
  children: ReactNode;
  close: () => void;
  title: string;
  full?: boolean;
  confirmation?: boolean;
}) {
  return (
    <AppSheet
      title={title}
      close={close}
      mode={full ? "full" : "auto"}
      presentation={confirmation ? "dialog" : "sheet"}
    >
      <div className="store-scroll blocks-sheet-content">{children}</div>
    </AppSheet>
  );
}

function Banner({ b, media, a }: { b: Block; media: Media[]; a: Actions }) {
  const [index, setIndex] = useState(0);
  const [hover, setHover] = useState(false);
  const [focus, setFocus] = useState(false);
  const [interacted, setInteracted] = useState(false);
  const [reduced, setReduced] = useState(true);
  const strip = useRef<HTMLDivElement>(null);
  const count =
    b.bannerMode === "single" ? Math.min(1, media.length) : media.length;

  useEffect(() => {
    const query = matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReduced(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);

  function select(next: number, smooth = true) {
    const scroller = strip.current;
    const slide = scroller?.children[next] as HTMLElement | undefined;
    if (!scroller || !slide) return;
    setIndex(next);
    scroller.scrollTo({
      left: slide.offsetLeft,
      behavior: smooth && !reduced ? "smooth" : "instant",
    });
  }

  useEffect(() => {
    if (
      !b.autoplay ||
      a.preview ||
      hover ||
      focus ||
      interacted ||
      reduced ||
      count < 2
    )
      return;
    const timer = setTimeout(
      () => select((index + 1) % count),
      (b.interval ?? 5) * 1000,
    );
    return () => clearTimeout(timer);
  }, [
    index,
    b.autoplay,
    b.interval,
    a.preview,
    hover,
    focus,
    interacted,
    reduced,
    count,
  ]);

  if (!count) return null;
  return (
    <div
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      onFocusCapture={() => setFocus(true)}
      onBlurCapture={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setFocus(false);
      }}
    >
      <div
        ref={strip}
        className="banner-strip rail"
        data-banner-mode={b.bannerMode ?? "full"}
        onPointerDown={() => setInteracted(true)}
        onScroll={(event) => {
          if (!interacted) return;
          const el = event.currentTarget;
          let nearest = 0;
          for (let i = 1; i < el.children.length; i++) {
            if (
              Math.abs(
                (el.children[i] as HTMLElement).offsetLeft - el.scrollLeft,
              ) <
              Math.abs(
                (el.children[nearest] as HTMLElement).offsetLeft -
                  el.scrollLeft,
              )
            )
              nearest = i;
          }
          setIndex(nearest);
        }}
      >
        {media.slice(0, count).map((item) => (
          <button
            key={item.id}
            className="image-button"
            onClick={() => a.media(item, b)}
          >
            <Photo src={item.image} aspect={b.ratio} alt={item.name} />
          </button>
        ))}
      </div>
      {b.indicator && count > 1 && (
        <div className="dots">
          {media.slice(0, count).map((item, i) => (
            <button
              key={item.id}
              aria-label={"Слайд " + (i + 1)}
              aria-pressed={i === index}
              className={i === index ? "active" : ""}
              onClick={() => {
                setInteracted(true);
                select(i);
              }}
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
}: {
  b: Block;
  c: Catalog;
  a: Actions;
  settings: StoreSettings;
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
    <section
      className="block"
      data-kind={b.kind}
      data-surface={b.surface ?? "none"}
      style={style}
    >
      {(b.title || b.showAll) && (
        <header className="block-title">
          {b.title && (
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
        <Banner b={b} media={selected(c.media)} a={a} />
      ) : b.kind === "product" || b.kind === "service" ? (
        <div
          className={`collection ${b.layout} size-${b.size} ${b.kind === "service" ? "services" : ""}`}
        >
          {(b.kind === "product"
            ? selected(c.products)
            : selected(c.services)
          ).map((p) => (
            <ProductCard
              key={p.id}
              p={p}
              b={b}
              a={a}
              settings={settings}
              service={b.kind === "service" ? (p as Service) : undefined}
            />
          ))}
        </div>
      ) : b.kind === "category" ? (
        <div
          className={"categories " + b.layout}
          data-style={b.categoryStyle}
          style={
            {
              "--category-size": (b.categorySize ?? 64) + "px",
            } as CSSProperties
          }
        >
          {selected(c.categories).map((cat) => (
            <button key={cat.id} onClick={() => a.category(cat.id)}>
              {b.categoryStyle !== "text" && (
                <Photo src={cat.image} alt={cat.name} />
              )}
              <span>{cat.name}</span>
            </button>
          ))}
        </div>
      ) : b.kind === "media" ? (
        <div className={`collection ${b.layout} size-${b.size} media`}>
          {selected(c.media)
            .filter((m) => b.mode !== "video" || m.video)
            .map((m) => (
              <div key={m.id}>
                <button className="media-tile" onClick={() => a.media(m, b)}>
                  <Photo src={m.image} aspect={b.ratio} alt={m.name} />
                  {b.mode === "video" && b.play !== false && (
                    <span className="play">
                      <Play fill="white" size={18} />
                    </span>
                  )}
                  {b.mode === "video" && m.duration && (
                    <span className="duration">{m.duration}</span>
                  )}
                  {b.linked &&
                  (m.productIds?.length || m.serviceIds?.length) ? (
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
                aria-label={s.name}
                data-surface={b.socialStyle}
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
                        ? b.brandColors
                          ? s.color
                          : "#202124"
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
          style={{ background: surfaces[b.surface ?? "white"] }}
        >
          {b.cover && <Photo src={c.company.image} aspect="16:9" />}
          <div className="company-row">
            {b.logo && <span className="logo">{c.company.logo}</span>}
            <div>
              <strong>{c.company.name}</strong>
              <small className="muted">{c.company.subtitle}</small>
            </div>
          </div>
          {b.description && <p>{c.company.description}</p>}
          {b.address && c.company.address && (
            <div className="info-row">
              <MapPin size={16} />
              {c.company.address}
            </div>
          )}
          {b.hours && c.company.hours && (
            <div className="info-row">
              <Clock size={16} />
              {c.company.hours}
            </div>
          )}
          {b.contacts && (
            <div className="info-actions">
              {c.company.phone &&
                /^\+?[0-9 ()-]{7,20}$/.test(c.company.phone) && (
                  <a href={"tel:" + c.company.phone.replace(/[^+0-9]/g, "")}>
                    <Phone size={19} />
                    Позвонить
                  </a>
                )}
              {c.company.messageUrl &&
                /^https:\/\//i.test(c.company.messageUrl) && (
                  <a
                    href={c.company.messageUrl}
                    target="_blank"
                    rel="noreferrer"
                  >
                    <MessageCircle size={19} />
                    Написать
                  </a>
                )}
              <button onClick={() => a.notice("Демонстрационная витрина")}>
                <Share2 size={19} />
                Поделиться
              </button>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
