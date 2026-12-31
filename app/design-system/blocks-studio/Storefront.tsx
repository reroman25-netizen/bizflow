"use client";

import React, { useState, useMemo, useEffect } from "react";
import dynamic from "next/dynamic";
import { Button } from "@/components/ui/Button";
import {
  House,
  LayoutGrid,
  ShoppingBag,
  UserRound,
  Heart,
  Share2,
  Search,
  Plus,
  Minus,
  ArrowUp,
  ArrowDown,
  Pencil,
  Copy,
  Eye,
  EyeOff,
  Trash2,
  X,
} from "lucide-react";
import {
  BlockView,
  ProductCard,
  ProductDetails,
  Sheet,
  Photo,
  type Actions,
} from "./blocks";
import {
  createBlock,
  blockEntries,
  entries,
  labels,
  money,
  changeCart,
  lineKey,
  type Block,
  type Catalog,
  type Kind,
  type Product,
  type Service,
  type Media,
  type CartLine,
  type StoreSettings,
  type StudioPlan,
} from "./model";
import { demoCatalog } from "./demo";
import "./style.css";

const CatalogV2Picker = dynamic(() => import("@/app/dashboard/CatalogV2").then((module) => module.CatalogV2Picker));

const presets: {
  name: string;
  description: string;
  kind: Kind;
  group: string;
  override?: Partial<Block>;
}[] = [
  {
    name: "Баннеры",
    description: "Карусель 21:9",
    kind: "banner",
    group: "Медиа",
  },
  {
    name: "Лента товаров",
    description: "Горизонтальная прокрутка",
    kind: "product",
    group: "Продажи",
  },
  {
    name: "Сетка товаров",
    description: "Два товара в ряд",
    kind: "product",
    group: "Продажи",
    override: { layout: "grid" },
  },
  {
    name: "Категории",
    description: "Визуальная навигация",
    kind: "category",
    group: "Продажи",
  },
  {
    name: "Услуги",
    description: "Запись и бронирование",
    kind: "service",
    group: "Продажи",
  },
  {
    name: "Вертикальные видео",
    description: "Медиа с товарами",
    kind: "media",
    group: "Медиа",
  },
  {
    name: "Фотогалерея",
    description: "Портфолио и фотографии",
    kind: "media",
    group: "Медиа",
    override: {
      mode: "photo",
      ratio: "1:1",
      layout: "grid",
      title: "Наши работы",
    },
  },
  {
    name: "Социальные сети",
    description: "Ссылки и контакты",
    kind: "social",
    group: "Информация",
  },
  {
    name: "Информация",
    description: "О компании",
    kind: "info",
    group: "Информация",
  },
];
const inert: Actions = {
  openProduct: () => {},
  openService: () => {},
  add: () => {},
  toggleFavorite: () => {},
  favorites: [],
  quantity: () => 0,
  change: () => {},
  category: () => {},
  all: () => {},
  media: () => {},
  notice: () => {},
  preview: true,
};
function Library({
  c,
  settings,
  close,
  add,
}: {
  c: Catalog;
  settings: StoreSettings;
  close: () => void;
  add: (b: Block) => void;
}) {
  const [search, setSearch] = useState("");
  const [group, setGroup] = useState("Все");
  const previews = useMemo(
    () =>
      presets.map((p) => {
        const source =
          entries(c, p.kind).length || p.kind === "info"
            ? c
            : demoCatalog(p.kind === "service" ? "beauty" : "fashion");
        return {
          ...p,
          source,
          block: createBlock(
            p.kind,
            entries(source, p.kind)
              .slice(0, 3)
              .map((x) => x.id),
            p.override,
          ),
        };
      }),
    [c],
  );
  return (
    <Sheet close={close} full>
      <div className="panel">
        <h2>Добавить блок</h2>
        <input
          placeholder="Найти блок"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <div className="pills">
          {["Все", "Продажи", "Медиа", "Информация"].map((x) => (
            <button
              key={x}
              className={group === x ? "selected" : ""}
              onClick={() => setGroup(x)}
            >
              {x}
            </button>
          ))}
        </div>
        {previews
          .filter(
            (p) =>
              (group === "Все" || p.group === group) &&
              p.name.toLowerCase().includes(search.toLowerCase()),
          )
          .map((p) => (
            <div className="library-card" key={p.name}>
              <div className="preview" inert={true}>
                <BlockView
                  b={p.block}
                  c={p.source}
                  a={inert}
                  settings={settings}
                />
              </div>
              <div className="between">
                <div>
                  <strong>{p.name}</strong>
                  <small className="muted">{p.description}</small>
                </div>
                <button
                  className="round dark"
                  aria-label={"Добавить " + p.name}
                  onClick={() =>
                    add(
                      createBlock(
                        p.kind,
                        [],
                        p.override,
                      ),
                    )
                  }
                >
                  <Plus />
                </button>
              </div>
            </div>
          ))}
      </div>
    </Sheet>
  );
}
function Editor({
  b,
  c,
  close,
  save,
}: {
  b: Block;
  c: Catalog;
  close: () => void;
  save: (b: Block) => void;
}) {
  const [d, setD] = useState(b);
  const [picking, pick] = useState(false);
  const patch = (p: Partial<Block>) => setD((x) => ({ ...x, ...p }));
  const selection = b.kind === "product" ? c.products :
    b.kind === "service" ? c.services :
    b.kind === "category" ? c.categories :
    c.media.filter((item) => b.kind === "banner" ||
      (d.mode === "video" ? Boolean(item.video) : Boolean(item.image)));
  const names = new Map(c.categories.map((item) => [item.id, item.name]));
  return (
    <Sheet close={picking ? () => pick(false) : close}>
      {picking ? <div className="panel">
        <CatalogV2Picker
          items={selection.map((item) => {
            if ("images" in item) return {
              id: item.id, name: item.name, image: item.images[0],
              price: item.price, category: names.get(item.categoryId),
            };
            const video = "video" in item && typeof item.video === "string" ? item.video : undefined;
            return { id: item.id, name: item.name, image: item.image || video, video: !item.image && Boolean(video) };
          })}
          selected={d.ids.filter((id) => selection.some((item) => item.id === id))}
          cancel={() => pick(false)}
          confirm={(ids) => {
            patch({ ids });
            pick(false);
          }}
        />
      </div> :
      <div className="panel">
        <h2>{labels[b.kind]}</h2>
        <label>
          Название
          <input
            value={d.title}
            onChange={(e) => patch({ title: e.target.value })}
            placeholder="Без заголовка"
          />
        </label>
        {["product", "service", "media", "category", "social"].includes(
          b.kind,
        ) && (
          <label>
            Расположение
            <select
              value={d.layout}
              onChange={(e) =>
                patch({ layout: e.target.value as Block["layout"] })
              }
            >
              <option value="rail">Лента</option>
              <option value="grid">Сетка</option>
              <option value="list">Список</option>
            </select>
          </label>
        )}
        {["product", "service", "media"].includes(b.kind) && (
          <label>
            Размер
            <select
              value={d.size}
              onChange={(e) => patch({ size: e.target.value as Block["size"] })}
            >
              {["S", "M", "L"].map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
          </label>
        )}
        {["banner", "product", "service", "media"].includes(b.kind) && (
          <label>
            Пропорции
            <select
              value={d.ratio}
              onChange={(e) => patch({ ratio: e.target.value })}
            >
              {["21:9", "16:9", "4:3", "1:1", "4:5", "9:16"].map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
          </label>
        )}
        <label>
          Скругление
          <select
            value={d.radius}
            onChange={(e) => patch({ radius: Number(e.target.value) })}
          >
            {[6, 12, 20].map((n) => (
              <option key={n}>{n}</option>
            ))}
          </select>
        </label>
        <label>
          Расстояние
          <select
            value={d.gap}
            onChange={(e) => patch({ gap: Number(e.target.value) })}
          >
            {[4, 8, 12].map((n) => (
              <option key={n}>{n}</option>
            ))}
          </select>
        </label>
        {b.kind === "banner" && (
          <>
            <label className="check">
              <input
                type="checkbox"
                checked={d.autoplay}
                onChange={(e) => patch({ autoplay: e.target.checked })}
              />
              Автопрокрутка
            </label>
            <label>
              Интервал
              <select
                value={d.interval}
                onChange={(e) => patch({ interval: Number(e.target.value) })}
              >
                {[3, 5, 7].map((n) => (
                  <option key={n}>{n}</option>
                ))}
              </select>
            </label>
          </>
        )}
        {(
          [
            "showAll",
            "description",
            "favorite",
            "duration",
            "labels",
            "play",
            "linked",
            "cover",
            "logo",
            "address",
            "hours",
            "contacts",
            "visible",
          ] as const
        )
          .filter((k) => d[k] !== undefined)
          .map((k) => (
            <label className="check" key={k}>
              <input
                type="checkbox"
                checked={!!d[k]}
                onChange={(e) => patch({ [k]: e.target.checked })}
              />
              {
                {
                  showAll: "Кнопка Все",
                  description: "Описание",
                  favorite: "Избранное",
                  duration: "Продолжительность",
                  labels: "Подписи",
                  play: "Значок воспроизведения",
                  linked: "Привязанные предложения",
                  cover: "Фото",
                  logo: "Логотип",
                  address: "Адрес",
                  hours: "Режим работы",
                  contacts: "Контакты",
                  visible: "Видимость",
                }[k]
              }
            </label>
          ))}
        {b.kind !== "info" && b.kind !== "social" && (
          <>
            <button type="button" className="cta" onClick={() => pick(true)}>Добавить из каталога</button>
            {d.ids.length > 0 && <small className="muted">Выбрано: {d.ids.length}</small>}
          </>
        )}
        {b.kind === "social" && blockEntries(c, b.kind).map((x) => (
          <label key={x.id} className="check">
            <input type="checkbox" checked={d.ids.includes(x.id)} onChange={(e) =>
              patch({ ids: e.target.checked ? [...d.ids, x.id] : d.ids.filter((id) => id !== x.id) })
            } />
            {x.name}
          </label>
        ))}
        <button className="cta dark" onClick={() => save(d)}>
          Сохранить изменения
        </button>
      </div>}
    </Sheet>
  );
}
export type StorefrontConnection = {
  plan: StudioPlan;
  catalog: import("./model").Catalog;
  buyer: import("./model").Catalog;
  save?: (plan: StudioPlan) => void;
  saveFeedback?: React.ReactNode;
  tools?: React.ReactNode;
  publicHref?: string;
  connectBack?: (handler: (() => boolean) | null) => void;
  demo?: boolean;
  embedded?: boolean;
  initialProduct?: string;
  commerce?: {
    change: (
      id: string,
      delta: number,
      variant?: string,
      seen?: number,
    ) => void;
    quantity: (id: string) => number;
    count: number;
    total: number;
    openCart: () => void;
    lines: {
      id: string;
      productId?: string;
      name?: string;
      price?: number;
      quantity: number;
    }[];
    canCheckout: boolean;
    busy: boolean;
    account?: React.ReactNode;
    buying: boolean;
  };
  readOnly?: boolean;
};
type StorefrontPage = "home" | "overview" | "cart" | "profile" | "favorites" | "media";

export default function Storefront({
  connected,
}: {
  connected: StorefrontConnection;
}) {
  const { settings, blocks } = connected.plan;
  const { commerce } = connected;
  const [editing, setEditing] = useState(false);
  const [page, setPage] = useState<StorefrontPage>("home");
  const isOverview = page === "overview";
  const editablePage = page === "home" || isOverview;
  const c = editing && editablePage ? connected.catalog : connected.buyer;
  const onPage = (block: Block) => (block.page === "overview") === isOverview;
  function setBlocks(update: (value: Block[]) => Block[]) {
    if (!editablePage) return;
    const other = blocks.filter((block) => !onPage(block));
    const next = update(blocks.filter(onPage));
    if (isOverview) {
      const overview = next.map((block): Block => ({ ...block, page: "overview" }));
      connected.save?.({ settings, blocks: [...other, ...overview] });
    } else {
      connected.save?.({ settings, blocks: [...next, ...other] });
    }
  }
  const [query, setQuery] = useState("");
  const [cat, setCat] = useState("");
  const [scope, setScope] = useState<string[] | null>(null);
  const [cart, setCart] = useState<CartLine[]>([]);
  const [favorites, setFavorites] = useState<string[]>([]);
  const [detail, setDetail] = useState<{ p: Product; s?: Service } | null>(
    null,
  );
  const [media, setMedia] = useState<Media | null>(null);
  const [library, setLibrary] = useState(false);
  const [draft, setDraft] = useState<Block | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);
  const [notice, setNotice] = useState("");
  const [manualShare, setManualShare] = useState(false);
  const change = (id: string, delta: number, v?: string) => {
    if (!commerce) {
      setCart((old) => changeCart(old, id, v, delta));
      return;
    }
    if (!commerce.buying) return;
    const product = [...c.products, ...c.services].find(
      (item) => item.id === id,
    );
    commerce.change(
      id,
      delta,
      v,
      product?.variants?.find((item) => item.id === v)?.price ?? product?.price,
    );
  };
  useEffect(() => {
    const offer = [
      ...connected.buyer.products,
      ...connected.buyer.services,
    ].find((item) => item.id === connected.initialProduct);
    if (offer)
      setDetail({
        p: offer,
        s: "duration" in offer ? (offer as Service) : undefined,
      });
  }, [connected.initialProduct]);
  useEffect(() => {
    if (!connected.connectBack) return;
    connected.connectBack(() => {
      if (manualShare) setManualShare(false);
      else if (draft) setDraft(null);
      else if (library) setLibrary(false);
      else if (detail) setDetail(null);
      else if (media) setMedia(null);
      else if (page !== "home") setPage("home");
      else return false;
      return true;
    });
    return () => connected.connectBack?.(null);
  }, [connected.connectBack, draft, library, detail, media, page, manualShare]);
  const navigate = (p: StorefrontPage) => {
    setPage(p);
    setScope(null);
    setCat("");
    setQuery("");
    setDetail(null);
    setNotice("");
  };
  const actions: Actions = {
    openProduct: (p) => setDetail({ p }),
    openService: (s) => setDetail({ p: s, s }),
    add: (p, v, quantity = 1) => change(p.id, quantity, v?.id),
    toggleFavorite: (id) =>
      setFavorites((old) =>
        old.includes(id) ? old.filter((x) => x !== id) : [...old, id],
      ),
    favorites,
    quantity: (id) =>
      commerce?.quantity(id) ??
      cart
        .filter((l) => l.productId === id && !l.variantId)
        .reduce((n, l) => n + l.quantity, 0),
    change: (id, d) => change(id, d),
    category: (id) => {
      navigate("overview");
      setCat(id);
    },
    all: (b) => {
      if (b.kind === "media") {
        navigate("media");
        setScope(b.ids);
      } else {
        navigate("overview");
        if (b.kind !== "category") setScope(b.ids);
      }
    },
    media: (m) => setMedia(m),
    pauseBanner: Boolean(media || detail),
    notice: setNotice,
    preview: !!connected.demo,
    share: connected.publicHref
      ? () => void share().catch(() => undefined)
      : undefined,
  };
  const a = editing && editablePage ? { ...inert, notice: setNotice } : actions;
  const total =
    commerce?.total ??
    cart.reduce((sum, l) => {
      const p = c.products.find((x) => x.id === l.productId);
      return (
        sum +
        (p?.variants?.find((v) => v.id === l.variantId)?.price ??
          p?.price ??
          0) *
          l.quantity
      );
    }, 0);
  const pageBlocks = blocks.filter((block) => onPage(block) && (editing || block.visible));
  const firstPhotoBlock = !editing && pageBlocks.find((block) => block.ids.some((id) => (
    block.kind === "product" ? c.products.some((product) => product.id === id && product.images.length > 0) :
    block.kind === "service" ? c.services.some((service) => service.id === id && service.images.length > 0) :
    block.kind === "banner" && c.media.some((media) => media.id === id && media.image)
  )));
  const showPageBlocks = page === "home" || (isOverview && !query && !cat && !scope);
  const listing = [...c.products, ...c.services].filter(
    (p) =>
      (!query || p.name.toLowerCase().includes(query.toLowerCase())) &&
      (!cat || p.categoryId === cat) &&
      (!scope || scope.includes(p.id)) &&
      (page !== "favorites" || favorites.includes(p.id)),
  );
  const move = (id: string, d: number) =>
    setBlocks((old) => {
      const copy = [...old];
      const i = copy.findIndex((b) => b.id === id);
      if (i + d >= 0 && i + d < copy.length)
        [copy[i], copy[i + d]] = [copy[i + d], copy[i]];
      return copy;
    });
  const count =
    commerce?.count ?? cart.reduce((sum, line) => sum + line.quantity, 0);
  const lines =
    commerce?.lines.map((line) => ({
      productId: line.productId ?? line.id,
      variantId: line.productId ? line.id : undefined,
      quantity: line.quantity,
      name: line.name,
      price: line.price,
      id: line.id,
    })) ??
    cart.map((line) => ({
      ...line,
      name: undefined,
      price: undefined,
      id: line.variantId ?? line.productId,
    }));
  async function share() {
    if (!connected.publicHref) return;
    const url = new URL(connected.publicHref, window.location.origin).href;
    if (navigator.share) {
      try {
        await navigator.share({ url });
        return;
      } catch (error) {
        if (!connected.embedded || (error instanceof Error && error.name === "AbortError")) return;
      }
    }
    try {
      await navigator.clipboard.writeText(url);
      if (connected.embedded) setNotice("Ссылка скопирована");
    } catch {
      if (connected.embedded) setManualShare(true);
    }
  }
  function toggleEditor() {
    navigate(isOverview ? "overview" : "home");
    setEditing((open) => !open);
  }
  return (
    <div className="tiyin-blocks">
      {!connected.readOnly && !connected.embedded && (
        <aside className="studio">
          {connected.demo && connected.tools}
          <button onClick={toggleEditor}>
            {editing ? "Вид покупателя" : "Редактировать"}
          </button>
        </aside>
      )}
      {connected.saveFeedback}
      <main
        className="phone"
        data-page={page}
        data-live-nav={commerce ? "floating" : undefined}
        data-workspace={connected.embedded || undefined}
        style={
          {
            background: settings.background,
            "--padding": settings.padding + "px",
            "--spacing": settings.gap + "px",
            "--accent": settings.accent,
          } as React.CSSProperties
        }
      >
        <header className="app-header">
          <span className="logo">
            {c.company.logoImage ? (
              <img src={c.company.logoImage} alt="" />
            ) : (
              c.company.logo
            )}
          </span>
          <div className="grow">
            <strong>{c.company.name}</strong>
            {!connected.embedded && <small className="muted">{c.company.subtitle}</small>}
          </div>
          {connected.embedded ? (
            <>
              <Button type="button" variant="secondary" size="sm" className="store-editor-toggle"
                leftIcon={<Pencil size={16} />} onClick={toggleEditor}>
                {editing ? "Вид покупателя" : "Редактировать"}
              </Button>
              <Button type="button" variant="secondary" size="icon" className="store-editor-share"
                aria-label="Поделиться" disabled={!connected.publicHref} onClick={() => void share()}>
                <Share2 size={20} />
              </Button>
            </>
          ) : (
            <>
              <button className="round" aria-label="Избранное" onClick={() => navigate("favorites")}>
                <Heart size={20} />
              </button>
              <button className="round" aria-label="Поделиться" disabled={!connected.publicHref}
                onClick={() => void share()}>
                <Share2 size={20} />
              </button>
            </>
          )}
        </header>
        <div className="screen">
          {notice && (
            <div className="notice">
              {notice}
              <button onClick={() => setNotice("")} aria-label="Закрыть">
                <X size={16} />
              </button>
            </div>
          )}
          {!connected.embedded && !editing &&
            settings.search &&
            ["home", "overview"].includes(page) && (
              <label className="search">
                <Search size={18} />
                <input
                  value={query}
                  placeholder="Поиск по каталогу"
                  onChange={(e) => {
                    setQuery(e.target.value);
                    setPage("overview");
                    setCat("");
                    setScope(null);
                  }}
                />
              </label>
            )}
          {showPageBlocks && (
            <>
              {pageBlocks.map((b) => (
                  <div
                    key={b.id}
                    data-block-id={b.id}
                    className={!b.visible ? "hidden-block" : ""}
                  >
                    {editing && (
                      <div className="toolbar">
                        <small>
                          {labels[b.kind]}
                          {!b.visible ? " · скрыт" : ""}
                        </small>
                        <button
                          aria-label="Вверх"
                          onClick={() => move(b.id, -1)}
                        >
                          <ArrowUp size={16} />
                        </button>
                        <button aria-label="Вниз" onClick={() => move(b.id, 1)}>
                          <ArrowDown size={16} />
                        </button>
                        <button
                          aria-label="Редактировать"
                          onClick={() => setDraft({ ...b, ids: [...b.ids] })}
                        >
                          <Pencil size={16} />
                        </button>
                        <button
                          aria-label="Дублировать"
                          onClick={() =>
                            setBlocks((old) => [
                              ...old,
                              {
                                ...b,
                                id: crypto.randomUUID(),
                                ids: [...b.ids],
                              },
                            ])
                          }
                        >
                          <Copy size={16} />
                        </button>
                        <button
                          aria-label="Видимость"
                          onClick={() =>
                            setBlocks((old) =>
                              old.map((x) =>
                                x.id === b.id
                                  ? { ...x, visible: !x.visible }
                                  : x,
                              ),
                            )
                          }
                        >
                          {b.visible ? <EyeOff size={16} /> : <Eye size={16} />}
                        </button>
                        <button
                          aria-label="Удалить"
                          onClick={() => setDeleting(b.id)}
                        >
                          <Trash2 size={16} />
                        </button>
                      </div>
                    )}
                    <BlockView b={b} c={c} a={a} settings={settings} priority={!!firstPhotoBlock && firstPhotoBlock.id === b.id} />
                  </div>
                ))}
              {editing && (
                <button className="add-block" onClick={() => setLibrary(true)}>
                  <Plus /> Добавить блок
                </button>
              )}
            </>
          )}
          {page === "home" || (isOverview && editing) ? null : page === "overview" || page === "favorites" ? (
            <>
              <h2>{page === "favorites" ? "Избранное" : "Обзор"}</h2>
              {page === "overview" && (
                <div className="pills">
                  <button
                    className={!cat ? "selected" : ""}
                    onClick={() => {
                      setCat("");
                      setScope(null);
                    }}
                  >
                    Все
                  </button>
                  {c.categories.map((x) => (
                    <button
                      key={x.id}
                      className={cat === x.id ? "selected" : ""}
                      onClick={() => {
                        setCat(x.id);
                        setScope(null);
                      }}
                    >
                      {x.name}
                    </button>
                  ))}
                </div>
              )}
              <div className="collection grid size-M">
                {listing.map((p, index) => (
                  <ProductCard
                    key={p.id}
                    p={p}
                    b={createBlock(
                      "duration" in p ? "service" : "product",
                      [],
                      { layout: "grid" },
                    )}
                    a={actions}
                    settings={settings}
                    service={"duration" in p ? (p as Service) : undefined}
                    priority={index < 2 && (!showPageBlocks || !firstPhotoBlock) ? (index === 0 ? "high" : "eager") : undefined}
                  />
                ))}
              </div>
              {!listing.length && <p className="muted">Ничего не найдено</p>}
            </>
          ) : page === "media" ? (
            <>
              <h2>Медиа</h2>
              <BlockView
                b={createBlock("media", scope ?? c.media.map((m) => m.id), {
                  layout: "grid",
                  showAll: false,
                  title: "",
                })}
                c={c}
                a={actions}
                settings={settings}
              />
            </>
          ) : page === "cart" ? (
            <>
              <h2>Корзина</h2>
              {!lines.length && <p className="muted">Корзина пока пуста</p>}
              {lines.map((l) => {
                const p = [...c.products, ...c.services].find(
                  (x) => x.id === l.productId,
                );
                const v = p?.variants?.find((x) => x.id === l.variantId);
                const price = commerce ? l.price : (v?.price ?? p?.price);
                return (
                  <div
                    className="cart-line"
                    key={lineKey(l.productId, l.variantId)}
                  >
                    <div className="between">
                      <div>
                        <strong>
                          {p?.name ?? l.name ?? "Позиция недоступна"}
                        </strong>
                        <small className="muted">{v?.label}</small>
                      </div>
                      <strong>
                        {price === undefined ? null : money(price * l.quantity)}
                      </strong>
                    </div>
                    <div className="stepper">
                      <button
                        onClick={() => change(l.productId, -1, l.variantId)}
                        aria-label="Уменьшить"
                      >
                        <Minus />
                      </button>
                      {l.quantity}
                      <button
                        onClick={() => change(l.productId, 1, l.variantId)}
                        aria-label="Увеличить"
                      >
                        <Plus />
                      </button>
                    </div>
                  </div>
                );
              })}
              {lines.length > 0 && (
                <button
                  className="cta"
                  disabled={
                    !!commerce &&
                    (!commerce.canCheckout ||
                      commerce.busy ||
                      lines.some((line) => line.price === undefined))
                  }
                  onClick={() =>
                    commerce
                      ? commerce.openCart()
                      : setNotice("Демо-заказ · оплата не производится")
                  }
                >
                  Оформить · {money(total)}
                </button>
              )}
            </>
          ) : (
            <>
              <h2>Профиль</h2>
              <div className="info">
                <UserRound />
                <p>Войдите, чтобы видеть заказы и бонусы.</p>
                {commerce?.account ?? (
                  <button className="cta dark" disabled>
                    Войти
                  </button>
                )}
                <button onClick={() => navigate("favorites")}>Избранное</button>
              </div>
            </>
          )}
        </div>
        {!editing && count > 0 && page !== "cart" && (
          <button className="cta cart-bar" onClick={() => navigate("cart")}>
            Корзина · {count} <span>{money(total)}</span>
          </button>
        )}
        <nav className="floating" aria-label="Меню витрины">
          {([
            { id: "home", n: "Главная", I: House },
            { id: "overview", n: "Обзор", I: LayoutGrid },
            { id: "cart", n: "Корзина", I: ShoppingBag },
            { id: "profile", n: "Профиль", I: UserRound },
          ] as const).map(({ id, n, I }) => (
            <button
              key={id}
              className={page === id ? "active" : ""}
              aria-label={n}
              aria-current={page === id ? "page" : undefined}
              onClick={() => navigate(id)}
            >
              <I size={22} />
              <small>{n}</small>
            </button>
          ))}
        </nav>
      </main>
      {manualShare && connected.publicHref && (
        <Sheet title="Поделиться" close={() => setManualShare(false)}>
          <div className="panel">
            <label>
              Ссылка на витрину
              <input readOnly value={new URL(connected.publicHref, window.location.origin).href}
                onFocus={(event) => event.currentTarget.select()} />
            </label>
          </div>
        </Sheet>
      )}
      {library && (
        <Library
          c={c}
          settings={settings}
          close={() => setLibrary(false)}
          add={(b) => {
            setLibrary(false);
            setDraft(b);
          }}
        />
      )}
      {draft && (
        <Editor
          key={draft.id}
          b={draft}
          c={c}
          close={() => setDraft(null)}
          save={(b) => {
            setBlocks((old) =>
              old.some((x) => x.id === b.id)
                ? old.map((x) => (x.id === b.id ? b : x))
                : [...old, b],
            );
            setDraft(null);
          }}
        />
      )}
      {deleting && (
        <Sheet close={() => setDeleting(null)}>
          <div className="panel">
            <h2>Удалить блок?</h2>
            <p>Данные каталога останутся.</p>
            <button
              className="cta"
              onClick={() => {
                setBlocks((old) => old.filter((x) => x.id !== deleting));
                setDeleting(null);
              }}
            >
              Удалить
            </button>
            <button onClick={() => setDeleting(null)}>Отмена</button>
          </div>
        </Sheet>
      )}
      {detail && (
        <ProductDetails
          key={detail.p.id}
          p={detail.p}
          service={detail.s}
          companyName={c.company.name}
          a={actions}
          settings={settings}
          close={() => setDetail(null)}
        />
      )}
      {media && !detail && (
        <Sheet close={() => setMedia(null)}>
          <div className="panel">
            <h2>{media.name}</h2>
            {media.video ? (
              <video
                controls
                playsInline
                poster={media.optimized?.poster || media.image}
                src={media.optimized?.video || media.video}
                onError={(event) => {
                  if (media.optimized?.video && event.currentTarget.src === media.optimized.video) {
                    event.currentTarget.src = media.video!;
                  }
                }}
              />
            ) : (
              <>
                <Photo src={media.image} aspect="9:16" />
              </>
            )}
            {[...c.products, ...c.services]
              .filter((p) =>
                [
                  ...(media.productIds ?? []),
                  ...(media.serviceIds ?? []),
                ].includes(p.id),
              )
              .map((p) => (
                <button
                  key={p.id}
                  className="cta"
                  onClick={() => {
                    setMedia(null);
                    "duration" in p
                      ? actions.openService(p as Service)
                      : actions.openProduct(p);
                  }}
                >
                  {p.name} · {money(p.price)}
                </button>
              ))}
          </div>
        </Sheet>
      )}
    </div>
  );
}
