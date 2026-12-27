"use client";

import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from "react";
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
import { Navigation } from "@/components/ui/Navigation";
import {
  BlockView,
  ProductCard,
  ProductDetails,
  Sheet,
  Photo,
  type Actions,
} from "./blocks";
import { Editor, Library, StoreControls, inertActions } from "./Editors";
import { blockEntries, demoCatalog, demoBlocks, type DemoKind } from "./demo";
import {
  canBuy,
  createBlock,
  labels,
  storeDefaults,
  money,
  changeCart,
  lineKey,
  type Block,
  type Product,
  type Service,
  type Media,
  type CartLine,
  type StoreSettings,
} from "./model";

const STORAGE_KEY = "tiyin:blocks-studio:v1";
const demos: DemoKind[] = ["food", "fashion", "beauty"];
type Page = "home" | "catalog" | "favorites" | "cart" | "profile" | "media";
type Screen = {
  page: Page;
  query: string;
  category: string;
  scope: string[] | null;
  mode?: "video" | "photo";
};
type Plan = { blocks: Block[]; settings: StoreSettings };
type Connected = {
  plan: Plan;
  catalog: import("./model").Catalog;
  buyer: import("./model").Catalog;
  save: (plan: Plan) => void;
  savingFailed: boolean;
  quote: (cart: CartLine[]) => Promise<number | null>;
  tools: React.ReactNode;
  readOnly?: boolean;
};
type Plans = Record<DemoKind, Plan>;
type Dialog =
  | { type: "library" | "settings" }
  | { type: "editor"; block: Block }
  | { type: "delete"; id: string }
  | { type: "details"; p: Product; service?: Service; block?: Block }
  | { type: "media"; media: Media; block?: Block };

const initialScreen: Screen = {
  page: "home",
  query: "",
  category: "",
  scope: null,
};
const navItems = [
  { id: "home", label: "Главная", icon: <House size={22} /> },
  { id: "catalog", label: "Каталог", icon: <LayoutGrid size={22} /> },
  { id: "cart", label: "Корзина", icon: <ShoppingBag size={22} /> },
  { id: "profile", label: "Профиль", icon: <UserRound size={22} /> },
] as const;

function initialPlans(): Plans {
  return Object.fromEntries(
    demos.map((kind) => [
      kind,
      {
        blocks: demoBlocks(demoCatalog(kind), kind),
        settings: { ...storeDefaults },
      },
    ]),
  ) as Plans;
}

function readPlans(raw: string, fallback: Plans) {
  const saved = JSON.parse(raw);
  return Object.fromEntries(
    demos.map((kind) => {
      const plan = saved?.[kind];
      const blocks = plan?.blocks;
      const settings = plan?.settings;
      if (
        !Array.isArray(blocks) ||
        !settings ||
        typeof settings !== "object" ||
        !blocks.every(
          (block) =>
            block &&
            Object.hasOwn(labels, block.kind) &&
            typeof block.id === "string" &&
            typeof block.title === "string" &&
            typeof block.ratio === "string" &&
            Array.isArray(block.ids),
        )
      )
        return [kind, fallback[kind]];
      return [kind, { blocks, settings: { ...storeDefaults, ...settings } }];
    }),
  ) as Plans;
}

export default function BlocksStudio({ connected }: { connected?: Connected }) {
  const [kind, setKind] = useState<DemoKind>("food");
  const [plans, setPlans] = useState<Plans>(initialPlans);
  const [editing, setEditing] = useState(false);
  const [screen, setScreen] = useState<Screen>(initialScreen);
  const [cart, setCart] = useState<CartLine[]>([]);
  const [favorites, setFavorites] = useState<string[]>([]);
  const [dialog, setDialog] = useState<Dialog>();
  const [notice, setNotice] = useState("");
  const [saveError, setSaveError] = useState(false);
  const currentPlans = useRef(plans);
  const currentScreen = useRef(screen);
  const pendingScroll = useRef<number | null>(null);
  const { blocks, settings } = connected?.plan ?? plans[kind];
  const sample = useMemo(() => demoCatalog(kind), [kind]);
  const catalog = connected ? (editing ? connected.catalog : connected.buyer) : sample;
  const activeOffer = dialog?.type === "details"
    ? [...catalog.products, ...catalog.services].find((item) => item.id === dialog.p.id)
    : undefined;
  const [checking, setChecking] = useState(false);

  useEffect(() => {
    try {
      const raw = connected ? null : localStorage.getItem(STORAGE_KEY);
      if (raw && !connected) {
        const parsed = readPlans(raw, currentPlans.current);
        currentPlans.current = parsed;
        setPlans(parsed);
      }
    } catch {
      setSaveError(true);
    }

    const oldRestoration = history.scrollRestoration;
    history.scrollRestoration = "manual";
    history.replaceState(
      { ...history.state, blocksStudio: initialScreen, blocksTop: 0 },
      "",
    );
    const restore = (event: PopStateEvent) => {
      if (!event.state?.blocksStudio) return;
      currentScreen.current = event.state.blocksStudio;
      pendingScroll.current = event.state.blocksTop ?? 0;
      setScreen(event.state.blocksStudio);
      setDialog(undefined);
      setNotice("");
    };
    window.addEventListener("popstate", restore);
    return () => {
      history.scrollRestoration = oldRestoration;
      window.removeEventListener("popstate", restore);
    };
  }, []);

  useEffect(() => {
    if (pendingScroll.current === null) return;
    const id = requestAnimationFrame(() => {
      if (pendingScroll.current === null) return;
      window.scrollTo(0, pendingScroll.current);
      pendingScroll.current = null;
    });
    return () => cancelAnimationFrame(id);
  }, [screen]);

  function write(next: Plans) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      setSaveError(false);
    } catch {
      setSaveError(true);
    }
  }

  function savePlan(patch: Partial<Plan>) {
    if (connected) {
      connected.save({ blocks, settings, ...patch });
      return;
    }
    const next = {
      ...currentPlans.current,
      [kind]: { ...currentPlans.current[kind], ...patch },
    };
    currentPlans.current = next;
    setPlans(next);
    write(next);
  }

  function close() {
    setDialog(undefined);
  }

  function navigate(page: Page, patch: Partial<Screen> = {}, replace = false) {
    const next = { ...initialScreen, page, ...patch };
    if (!replace)
      history.replaceState(
        {
          ...history.state,
          blocksStudio: currentScreen.current,
          blocksTop: scrollY,
        },
        "",
      );
    history[replace ? "replaceState" : "pushState"](
      { ...history.state, blocksStudio: next, blocksTop: 0 },
      "",
    );
    currentScreen.current = next;
    if (!replace) pendingScroll.current = 0;
    setScreen(next);
    setNotice("");
    close();
  }

  function switchKind(next: DemoKind) {
    setKind(next);
    setCart([]);
    setFavorites([]);
    setEditing(false);
    navigate("home");
  }

  function change(id: string, delta: number, variantId?: string) {
    const product = catalog.products.find((item) => item.id === id);
    if (!product || (delta > 0 && !canBuy(product, variantId))) return;
    setCart((old) => changeCart(old, id, variantId, delta));
  }

  const actions: Actions = {
    openProduct: (p, block) => setDialog({ type: "details", p, block }),
    openService: (service, block) =>
      setDialog({ type: "details", p: service, service, block }),
    add: (p, variant, quantity = 1) => change(p.id, quantity, variant?.id),
    toggleFavorite: (id) =>
      setFavorites((old) =>
        old.includes(id) ? old.filter((x) => x !== id) : [...old, id],
      ),
    favorites,
    quantity: (id) =>
      cart.find((line) => line.productId === id && !line.variantId)?.quantity ??
      0,
    change,
    category: (id) => navigate("catalog", { category: id }),
    all: (block) =>
      block.kind === "media"
        ? navigate("media", { scope: block.ids, mode: block.mode })
        : navigate("catalog", {
            scope: block.kind === "category" ? null : block.ids,
          }),
    media: (media, block) => setDialog({ type: "media", media, block }),
    notice: setNotice,
  };

  function move(index: number, step: number) {
    const next = [...blocks];
    const target = index + step;
    if (target < 0 || target >= next.length) return;
    [next[index], next[target]] = [next[target], next[index]];
    savePlan({ blocks: next });
  }

  const offers = [...catalog.products, ...catalog.services];
  const filtered = offers.filter((offer) => {
    const query = screen.query.trim().toLowerCase();
    const category = catalog.categories.find(
      (item) => item.id === offer.categoryId,
    )?.name;
    return (
      (!query ||
        [offer.name, offer.description, category].some((text) =>
          text?.toLowerCase().includes(query),
        )) &&
      (!screen.category || offer.categoryId === screen.category) &&
      (!screen.scope || screen.scope.includes(offer.id)) &&
      (screen.page !== "favorites" || favorites.includes(offer.id))
    );
  });
  const lines = cart.flatMap((line) => {
    const product = catalog.products.find((item) => item.id === line.productId);
    if (!product || !canBuy(product, line.variantId)) return [];
    const variant = product.variants?.find(
      (item) => item.id === line.variantId,
    );
    return [
      {
        line,
        product,
        variant,
        amount: (variant?.price ?? product.price) * line.quantity,
      },
    ];
  });
  const total = lines.reduce((sum, item) => sum + item.amount, 0);
  const count = lines.reduce((sum, item) => sum + item.line.quantity, 0);
  const a = editing ? inertActions : actions;

  return (
    <div
      className="tiyin-blocks"
      data-ui-theme="light"
      style={{ "--accent": settings.accent } as CSSProperties}
    >
      {!connected?.readOnly && <aside className="blocks-toolbar">
        <strong>TIYIN Blocks Studio 1.0</strong>
        {connected?.tools}
        {!connected && <select
          aria-label="Демонстрационная витрина"
          value={kind}
          onChange={(e) => switchKind(e.target.value as DemoKind)}
        >
          <option value="food">Кафе</option>
          <option value="fashion">Магазин одежды</option>
          <option value="beauty">Салон красоты</option>
        </select>}
        <button
          type="button"
          onClick={() => {
            navigate("home");
            setEditing((value) => !value);
          }}
        >
          {editing ? "Вид покупателя" : "Редактировать"}
        </button>
        {editing && (
          <button type="button" onClick={() => setDialog({ type: "settings" })}>
            Настройки витрины
          </button>
        )}
      </aside>}
      {connected?.savingFailed && <div className="studio-save" role="alert">Изменения не сохранены. Откройте витрину повторно и повторите правку.</div>}
      {saveError && (
        <div className="studio-save" role="alert">
          Изменения пока хранятся только в открытой вкладке.
          <button type="button" onClick={() => write(currentPlans.current)}>
            Повторить сохранение
          </button>
        </div>
      )}
      <main
        className="phone"
        data-page={screen.page}
        style={
          {
            background: settings.background,
            "--padding": settings.padding + "px",
            "--spacing": settings.gap + "px",
            "--accent": settings.accent,
          } as CSSProperties
        }
      >
        <header className="app-header" data-header={settings.header}>
          <span className="logo">{catalog.company.logo}</span>
          <div className="grow">
            <strong>{catalog.company.name}</strong>
            <small className="muted">{catalog.company.subtitle}</small>
          </div>
          <button
            className="round"
            aria-label="Избранное"
            onClick={() => navigate("favorites")}
          >
            <Heart size={20} />
          </button>
          <button
            className="round"
            aria-label="Поделиться"
            onClick={() => setNotice("Демонстрационная витрина")}
          >
            <Share2 size={20} />
          </button>
        </header>
        <div className="screen">
          {notice && (
            <div className="notice" role="status">
              {notice}
              <button
                onClick={() => setNotice("")}
                aria-label="Закрыть сообщение"
              >
                <X size={16} />
              </button>
            </div>
          )}
          {!editing &&
            settings.search &&
            ["home", "catalog"].includes(screen.page) && (
              <label className="search">
                <Search size={18} />
                <input
                  aria-label="Поиск по каталогу"
                  value={screen.query}
                  placeholder="Поиск по каталогу"
                  onChange={(e) =>
                    navigate(
                      "catalog",
                      { query: e.target.value },
                      screen.page === "catalog",
                    )
                  }
                />
              </label>
            )}
          {screen.page === "home" && (
            <>
              {blocks.map(
                (block, index) =>
                  (editing || block.visible) && (
                    <div
                      key={block.id}
                      className={!block.visible ? "hidden-block" : undefined}
                      data-block-id={block.id}
                    >
                      {editing && (
                        <div
                          className="toolbar"
                          aria-label={"Управление блоком " + labels[block.kind]}
                        >
                          <small>
                            {block.title || labels[block.kind]}
                            {!block.visible ? " · скрыт" : ""}
                          </small>
                          <button
                            aria-label="Вверх"
                            disabled={index === 0}
                            onClick={() => move(index, -1)}
                          >
                            <ArrowUp size={16} />
                          </button>
                          <button
                            aria-label="Вниз"
                            disabled={index === blocks.length - 1}
                            onClick={() => move(index, 1)}
                          >
                            <ArrowDown size={16} />
                          </button>
                          <button
                            aria-label="Редактировать блок"
                            onClick={() => setDialog({ type: "editor", block })}
                          >
                            <Pencil size={16} />
                          </button>
                          <button
                            aria-label="Дублировать"
                            onClick={() =>
                              savePlan({
                                blocks: [
                                  ...blocks,
                                  {
                                    ...block,
                                    id: crypto.randomUUID(),
                                    ids: [...block.ids],
                                  },
                                ],
                              })
                            }
                          >
                            <Copy size={16} />
                          </button>
                          <button
                            aria-label={block.visible ? "Скрыть" : "Показать"}
                            onClick={() =>
                              savePlan({
                                blocks: blocks.map((x) =>
                                  x.id === block.id
                                    ? { ...x, visible: !x.visible }
                                    : x,
                                ),
                              })
                            }
                          >
                            {block.visible ? (
                              <EyeOff size={16} />
                            ) : (
                              <Eye size={16} />
                            )}
                          </button>
                          <button
                            aria-label="Удалить блок"
                            onClick={() =>
                              setDialog({ type: "delete", id: block.id })
                            }
                          >
                            <Trash2 size={16} />
                          </button>
                        </div>
                      )}
                      <div inert={editing || undefined}>
                        <BlockView
                          b={block}
                          c={catalog}
                          a={a}
                          settings={settings}
                        />
                      </div>
                    </div>
                  ),
              )}
              {editing && (
                <button
                  className="add-block"
                  onClick={() => setDialog({ type: "library" })}
                >
                  <Plus />
                  Добавить блок
                </button>
              )}
            </>
          )}
          {(screen.page === "catalog" || screen.page === "favorites") && (
            <>
              <h2>{screen.page === "favorites" ? "Избранное" : "Каталог"}</h2>
              {screen.page === "catalog" && (
                <div className="pills">
                  <button
                    className={
                      !screen.category && !screen.scope ? "selected" : ""
                    }
                    onClick={() =>
                      navigate("catalog", { query: screen.query }, true)
                    }
                  >
                    Все
                  </button>
                  {catalog.categories.map((category) => (
                    <button
                      key={category.id}
                      className={
                        screen.category === category.id ? "selected" : ""
                      }
                      aria-pressed={screen.category === category.id}
                      onClick={() =>
                        navigate(
                          "catalog",
                          { category: category.id, query: screen.query },
                          true,
                        )
                      }
                    >
                      {category.name}
                    </button>
                  ))}
                </div>
              )}
              <div className="collection grid size-M">
                {filtered.map((p) => {
                  const service = "duration" in p ? (p as Service) : undefined;
                  return (
                    <ProductCard
                      key={p.id}
                      p={p}
                      b={createBlock(service ? "service" : "product", [], {
                        id: p.id,
                        layout: "grid",
                      })}
                      a={actions}
                      settings={settings}
                      service={service}
                    />
                  );
                })}
              </div>
              {!filtered.length && <p className="muted">Ничего не найдено</p>}
            </>
          )}
          {screen.page === "media" && (
            <>
              <h2>Медиа</h2>
              <BlockView
                b={createBlock(
                  "media",
                  screen.scope ??
                    blockEntries(catalog, "media", screen.mode).map(
                      (m) => m.id,
                    ),
                  {
                    id: "media-list",
                    layout: "grid",
                    showAll: false,
                    title: "",
                    mode: screen.mode ?? "photo",
                  },
                )}
                c={catalog}
                a={actions}
                settings={settings}
              />
            </>
          )}
          {screen.page === "cart" && (
            <>
              <h2>Корзина</h2>
              {!lines.length && <p className="muted">Корзина пока пуста</p>}
              {lines.map(({ line, product, variant, amount }) => (
                <div
                  className="cart-line"
                  key={lineKey(line.productId, line.variantId)}
                >
                  <div className="between">
                    <div>
                      <strong>{product.name}</strong>
                      <small className="muted">{variant?.label}</small>
                    </div>
                    <strong>{money(amount)}</strong>
                  </div>
                  <div className="stepper">
                    <button
                      onClick={() => change(product.id, -1, variant?.id)}
                      aria-label="Уменьшить"
                    >
                      <Minus />
                    </button>
                    {line.quantity}
                    <button
                      onClick={() => change(product.id, 1, variant?.id)}
                      aria-label="Увеличить"
                    >
                      <Plus />
                    </button>
                  </div>
                </div>
              ))}
              {!!lines.length && (
                <button
                  className="cta"
                  disabled={checking}
                  onClick={async () => {
                    if (!connected) {
                      setNotice("В демо оформление заказа и оплата недоступны.");
                      return;
                    }
                    setChecking(true);
                    try {
                      const amount = await connected.quote(lines.map(({ line }) => line));
                      setNotice(amount === null
                        ? "Корзина изменилась. Проверьте доступность позиций."
                        : "Проверенная сумма · " + money(amount));
                    } catch {
                      setNotice("Не удалось проверить корзину.");
                    } finally {
                      setChecking(false);
                    }
                  }}
                >
                  {connected ? "Проверить корзину" : "Оформить"} · {money(total)}
                </button>
              )}
            </>
          )}
          {screen.page === "profile" && (
            <>
              <h2>Профиль</h2>
              <div className="info">
                <UserRound />
                <p>В демо вход и история заказов недоступны.</p>
                <button
                  className="cta dark"
                  onClick={() => navigate("favorites")}
                >
                  Избранное
                </button>
              </div>
            </>
          )}
        </div>
        {!editing && count > 0 && screen.page !== "cart" && (
          <button className="cta cart-bar" onClick={() => navigate("cart")}>
            Корзина · {count}
            <span>{money(total)}</span>
          </button>
        )}
        {!editing && settings.nav !== "none" && (
          <Navigation
            className={
              "blocks-nav " +
              settings.nav +
              (settings.navLabels ? "" : " without-labels")
            }
            items={navItems}
            current={screen.page as (typeof navItems)[number]["id"]}
            label="Меню витрины"
            variant={settings.nav === "floating" ? "capsule" : "standard"}
            onSelect={navigate}
          />
        )}
      </main>
      {dialog?.type === "library" && (
        <Library
          catalog={catalog}
          settings={settings}
          close={close}
          add={(block) => {
            if (!connected) savePlan({ blocks: [...blocks, block] });
            setDialog({ type: "editor", block: connected ? { ...block, ids: [] } : block });
          }}
        />
      )}
      {dialog?.type === "editor" && (
        <Editor
          key={dialog.block.id}
          block={dialog.block}
          catalog={catalog}
          close={close}
          save={(block) => {
            savePlan({
              blocks: blocks.some((item) => item.id === block.id)
                ? blocks.map((item) => item.id === block.id ? block : item)
                : [...blocks, block],
            });
            close();
          }}
        />
      )}
      {dialog?.type === "settings" && (
        <StoreControls
          settings={settings}
          close={close}
          save={(settings) => {
            savePlan({ settings });
            close();
          }}
        />
      )}
      {dialog?.type === "delete" && (
        <Sheet title="Удалить блок?" close={close} confirmation>
          <div className="panel">
            <h2>Удалить блок?</h2>
            <p>Данные каталога останутся.</p>
            <button
              className="cta"
              onClick={() => {
                savePlan({
                  blocks: blocks.filter((block) => block.id !== dialog.id),
                });
                close();
              }}
            >
              Удалить
            </button>
            <button onClick={close}>Отмена</button>
          </div>
        </Sheet>
      )}
      {dialog?.type === "details" && activeOffer && (
        <ProductDetails
          key={dialog.p.id}
          p={activeOffer}
          service={"duration" in activeOffer ? activeOffer as Service : undefined}
          block={dialog.block}
          companyName={catalog.company.name}
          a={actions}
          settings={settings}
          close={close}
        />
      )}
      {dialog?.type === "media" && (
        <Sheet title={dialog.media.name} close={close}>
          <div className="panel">
            <h2>{dialog.media.name}</h2>
            {dialog.media.video && dialog.block?.mode !== "photo" ? (
              <video
                controls
                playsInline
                preload="metadata"
                poster={dialog.media.image}
                src={dialog.media.video}
              />
            ) : (
              <Photo
                src={dialog.media.image}
                aspect={dialog.block?.ratio ?? "9:16"}
              />
            )}
            {dialog.block?.linked !== false &&
              offers
                .filter((item) =>
                  [
                    ...(dialog.media.productIds ?? []),
                    ...(dialog.media.serviceIds ?? []),
                  ].includes(item.id),
                )
                .map((item) => (
                  <button
                    key={item.id}
                    className="cta"
                    onClick={() =>
                      "duration" in item
                        ? actions.openService(item as Service)
                        : actions.openProduct(item)
                    }
                  >
                    {item.name} · {money(item.price)}
                  </button>
                ))}
          </div>
        </Sheet>
      )}
    </div>
  );
}
