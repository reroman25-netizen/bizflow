"use client";
import { useRef, useState, type CSSProperties, type ReactNode } from "react";
import {
  LayoutGrid,
  Pencil,
  UserRound,
  Home,
  Layers,
  Info,
  ChevronRight,
  ImageOff,
  MapPin,
  Clock,
  Phone,
} from "lucide-react";
import { Editable, CollectionView, type Editor } from "./Collections";
import { Navigation } from "../ui/Navigation";
import { Card } from "../ui/Card";
import { Sheet } from "../ui/Sheet";

import type { AppDesign } from "../../lib/appDesign.server";
import "./renderer.css";
import { Commerce, Labels, Price, useCart } from "./Cart";
import { ShoppingBag, Search } from "lucide-react";
import { getProductPhotos } from "../../lib/storeProduct";

export type Asset = { id: string; kind: "image" | "video"; url: string };
export type Product = {
  catalog_variants?: import("../../lib/catalogVariants").VariantConfig | null;
  description?: string | null;
  duration_label?: string | null;
  gallery_urls?: string[] | null;
  old_price?: number | null;
  badges?: string[] | null;
  id: string;
  name: string;
  category?: string | null;
  price: number;
  item_type?: string | null;
  image_url?: string | null;
};
export type Profile = Partial<
  Record<
    | "logo"
    | "address"
    | "hours"
    | "phone"
    | "description"
    | "telegram"
    | "instagram"
    | "whatsapp",
    string
  >
>;
export type View = {
  checkout?: boolean;
  scope?: { business: string; app: string };
  name: string;
  profile: Profile;
  design: AppDesign;
  shop: boolean;
  assets: Asset[];
  products: Product[];
};
function Media({
  asset,
  placeholder,
}: {
  asset?: Asset;
  placeholder?: ReactNode;
}) {
  const [broken, fail] = useState("");
  if (!asset || broken === asset.url)
    return (
      <>
        {placeholder ?? (
          <span className="pw-missing">
            <ImageOff />
            Файл недоступен
          </span>
        )}
      </>
    );
  const props = { src: asset.url, onError: () => fail(asset.url) };
  return asset.kind === "video" ? (
    <video {...props} controls playsInline preload="metadata" />
  ) : (
    <img {...props} alt="" />
  );
}
export function Renderer({
  editor,
  view,
  mode,
  page,
  onPage,
  account,
  placeholder,
  busy,
  error,
  initialProduct,
  apiBase,
}: {
  view: View;
  editor?: Editor;
  mode: "edit" | "preview" | "public";
  page: number;
  onPage: (n: number) => void;
  account?: ReactNode;
  placeholder?: (id: string) => ReactNode;
  busy?: boolean;
  error?: string;
  initialProduct?: string;
  apiBase?: string;
}) {
  const { name, profile, design: d, products, assets } = view;
  const [filter, setFilter] = useState(""),
    [info, show] = useState(false);
  const [query, search] = useState(""),
    [panel, open] = useState(() => mode === "public" && products.some(p => p.id === initialProduct) ? initialProduct! : "");
  const accountRef = useRef<HTMLSpanElement>(null);
  const [extra, display] = useState("");
  const basket = useCart(view, mode === "public", apiBase);
  const pages = d.pages.map((p, i) => ({ ...p, i })).filter((p) => !p.hidden);
  const at =
    mode === "edit"
      ? page
      : (pages.find((p) => p.i === page)?.i ?? pages[0]?.i ?? -1);
  const current = d.pages[at],
    blocks = current?.blocks ?? [];
  const accent =
    d.accent ??
    { clay: "#994b29", forest: "#106354", ocean: "#096ce1" }[d.theme];
  const [red, green, blue] = [1, 3, 5].map((i) => {
    const v = parseInt(accent.slice(i, i + 2), 16) / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  const foreground =
    red * 0.2126 + green * 0.7152 + blue * 0.0722 > 0.179 ? "#000" : "#fff";
  const categories = [
    ...new Set(products.map((p) => p.category).filter((s): s is string => !!s)),
  ];
  const category = categories.includes(filter) ? filter : "";
  const term = query.trim().toLocaleLowerCase("ru");
  const matches = products.filter(
    (p) =>
      (!category || p.category === category) &&
      [p.name, p.category, p.description]
        .join(" ")
        .toLocaleLowerCase("ru")
        .includes(term),
  );
  const select = (i: number) => {
    setFilter("");
    search("");
    onPage(i);
    if (mode === "public") window.scrollTo(0, 0);
  };
  const asset = (id?: string) => assets.find((a) => a.id === id);
  const row = (p: Product, caption?: string) => (
    <Card key={p.id} padding="none" className="pw-row">
      <button
        type="button"
        className="pc-open"
        aria-label={p.name}
        onClick={() => (display(""), open(p.id))}
      />
      {getProductPhotos(p).length > 0 && (
        <div>
          <Media
            asset={assets.find(
              (a) => a.url === getProductPhotos(p)[0] && a.kind === "image",
            )}
          />
        </div>
      )}
      <span>
        <small>
          {caption || p.category || (p.item_type === "service" ? "Услуга" : "")}
        </small>
        <strong>{p.name}</strong>
        <Labels p={p} />
      </span>
      <Price product={p} />
    </Card>
  );
  const picture = (id?: string) =>
    id && ["sky", "pine", "sand"].includes(id) ? (
      <div className={"ta-photo ta-" + id} />
    ) : (
      <Media asset={asset(id)} placeholder={id && placeholder?.(id)} />
    );
  const hasInfo = Object.entries(profile).some(([k, v]) => k !== "logo" && v);
  const dock = d.menu && pages.length > 0;
  return (
    <div
      className="pw"
      data-mode={mode}
      style={
        { "--pw-color": accent, "--pw-on-color": foreground } as CSSProperties
      }
    >
      <header>
        {profile.logo && asset(profile.logo) ? (
          <div>{picture(profile.logo)}</div>
        ) : (
          <b>{name.slice(0, 1)}</b>
        )}
        <strong>{name}</strong>
        {mode === "public" && account && (
          <span className="pw-account" ref={accountRef}>
            {account}
          </span>
        )}
        {view.shop && (
          <button
            className="pc-cart"
            aria-label={"Корзина · " + basket.cart.count}
            onClick={() => {
              open("cart");
              void basket.update();
            }}
          >
            <ShoppingBag size={21} />
            {basket.cart.items.length > 0 && (
              <span>{basket.cart.count || "!"}</span>
            )}
          </button>
        )}
        {hasInfo && (
          <button aria-label="О компании" onClick={() => show(true)}>
            <Info size={21} />
          </button>
        )}
      </header>
      {((!dock && pages.length > 1) ||
        (mode === "edit" && d.pages.length > 1)) && (
        <select
          aria-label="Страница"
          value={at}
          onChange={(e) => select(Number(e.target.value))}
        >
          {d.pages.map((p, i) =>
            !p.hidden || mode === "edit" ? (
              <option key={i} value={i}>
                {p.title}
              </option>
            ) : null,
          )}
        </select>
      )}
      <section key={at} className="pw-body">
        {blocks.map((b, i) => (
          <Editable key={i} index={i} blocks={blocks} editor={editor}>
            {b.group ? (
              <CollectionView
                blocks={blocks}
                index={i}
                products={products}
                editor={editor}
                open={open}
                filter={editor ? "" : category}
                choose={setFilter}
                picture={picture}
                photo={(p) => (
                  <Media
                    asset={assets.find(
                      (a) =>
                        a.kind === "image" && a.url === getProductPhotos(p)[0],
                    )}
                    placeholder={<ShoppingBag size={25} />}
                  />
                )}
              />
            ) : (
              (() => {
                if (b.kind === "product") {
                  const p = products.find((p) => p.id === b.product);
                  return p ? <div key={i}>{row(p, b.text)}</div> : null;
                }
                if (b.kind === "slide" && !editor) {
                  if (blocks[i - 1]?.kind === "slide") return null;
                  const slides = [];
                  for (let j = i; blocks[j]?.kind === "slide"; j++)
                    slides.push(
                      <figure key={j}>
                        {picture(blocks[j].media)}
                        <figcaption>{blocks[j].text}</figcaption>
                      </figure>,
                    );
                  return (
                    <div className="ta-slides pw-slides" key={i}>
                      {slides}
                    </div>
                  );
                }
                if (b.kind === "section") return <h2 key={i}>{b.text}</h2>;
                if (b.kind === "text") return <p key={i}>{b.text}</p>;
                return (
                  <figure key={i} className={"pw-" + b.kind}>
                    {picture(b.media)}
                    <figcaption>{b.text}</figcaption>
                  </figure>
                );
              })()
            )}
          </Editable>
        ))}
        {busy ? (
          <p role="status">Загрузка…</p>
        ) : error ? (
          <p role="alert">{error}</p>
        ) : at === 0 &&
          (d.catalog ?? view.shop) &&
          !(editor && blocks.some((b) => b.group)) ? (
          <section className="ta-assortment pw-list">
            <h2>Каталог</h2>
            <label className="pc-search">
              <Search size={19} />
              <input
                type="search"
                aria-label="Поиск в каталоге"
                placeholder="Поиск по каталогу"
                value={query}
                onChange={(e) => search(e.target.value)}
              />
            </label>
            {categories.length > 1 && (
              <div className="pw-tabs">
                {["", ...categories].map((c) => (
                  <button
                    key={c}
                    aria-pressed={category === c}
                    onClick={() => setFilter(c)}
                  >
                    {c || "Все"}
                  </button>
                ))}
              </div>
            )}
            {matches.map((p) => row(p))}
            {!!products.length && !matches.length && <p>Ничего не найдено</p>}
            {!products.length && <p>Пока нет доступных позиций</p>}
          </section>
        ) : (
          !blocks.some(
            (b) =>
              b.kind !== "product" || products.some((p) => p.id === b.product),
          ) && <p>На странице пока нет материалов</p>
        )}
      </section>
      {hasInfo && (
        <button className="pw-about" onClick={() => show(true)}>
          О компании
          <ChevronRight size={18} />
        </button>
      )}
      {editor?.extra}
      {(dock || editor) && (
        <div className="pw-menuline">
          {dock && (
            <Navigation
              className="pw-nav pw-many"
              variant={mode === "edit" ? "floating" : "compact"}
              label="Страницы приложения"
              items={[
                ...pages.map((p, i) => ({
                  id: String(p.i),
                  label: p.label || p.title,
                  icon: i === 0 ? <Home /> : <Layers />,
                })),
                ...(view.shop && d.shortcuts?.catalog !== false
                  ? [
                      {
                        id: "catalog",
                        label: d.shortcuts?.labels[0] || "Каталог",
                        icon: <LayoutGrid />,
                      },
                    ]
                  : []),
                ...(view.shop && d.shortcuts?.cart !== false
                  ? [
                      {
                        id: "cart",
                        label: d.shortcuts?.labels[1] || "Корзина",
                        icon: <ShoppingBag />,
                      },
                    ]
                  : []),
                ...(account || mode !== "public"
                  ? [
                      {
                        id: "profile",
                        label: d.shortcuts?.labels[2] || "Профиль",
                        icon: <UserRound />,
                      },
                    ]
                  : []),
              ]}
              current={String(at)}
              onSelect={(v) => {
                if (editor?.menu) {
                  editor.menu();
                  return;
                }
                if (v === "cart") {
                  open("cart");
                  void basket.update();
                } else if (v === "profile") {
                  if (account)
                    accountRef.current?.querySelector("button")?.click();
                  else display(v);
                } else if (v === "catalog") {
                  setFilter("");
                  search("");
                  display(v);
                } else select(+v);
              }}
            />
          )}
          {editor?.menu && (
            <button
              className="pw-menuedit"
              aria-label="Меню клиента"
              onClick={editor.menu}
            >
              <Pencil size={17} />
              {!dock && "Включить меню"}
            </button>
          )}
        </div>
      )}
      {extra && (
        <Sheet
          title={extra === "profile" ? "Профиль" : "Каталог"}
          close={() => display("")}
        >
          {extra === "profile" ? (
            <p>
              Вход доступен в опубликованном приложении с включённой
              регистрацией.
            </p>
          ) : (
            <div className="pw-list">
              <input
                type="search"
                aria-label="Поиск товаров"
                placeholder="Поиск по каталогу"
                value={query}
                onChange={(e) => search(e.target.value)}
              />
              {matches.map((p) => row(p))}
              {!matches.length && <p>Нет товаров</p>}
            </div>
          )}
        </Sheet>
      )}
      {panel && (
        <Commerce
          key={panel}
          current={panel}
          open={open}
          model={basket}
          apiBase={apiBase}
          view={view}
          demo={mode !== "public"}
        />
      )}
      {info && (
        <Sheet title={name} close={() => show(false)}>
          <div className="pw-info">
            <p>{profile.description}</p>
            {[
              profile.address,
              profile.hours,
              profile.phone,
              profile.telegram,
              profile.instagram,
              profile.whatsapp,
            ].map((s, i) =>
              s ? (
                <p key={i}>
                  {
                    [<MapPin key="a" />, <Clock key="b" />, <Phone key="c" />][
                      i
                    ]
                  }
                  {s}
                </p>
              ) : null,
            )}
          </div>
        </Sheet>
      )}
    </div>
  );
}
