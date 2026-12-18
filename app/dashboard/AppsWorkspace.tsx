"use client";
import {
  Library,
  Visual,
  History,
  BlockList,
  PageEditor,
  useMedia,
} from "./AppStudio";
import { getSupabaseClient } from "@/lib/supabaseClient";
import { useState, useEffect, useRef } from "react";
import {
  Home,
  ShoppingBag,
  Smartphone,
  Settings2,
  ChevronLeft,
  ChevronsUpDown,
  Plus,
  Eye,
  PenLine,
  Palette,
  Images,
  Layers,
  Files,
  Menu,
  Store,
  Globe,
  Info,
  WalletCards,
  Truck,
  Gift,
  Users,
  UserCheck,
  Megaphone,
  QrCode,
  ArrowUp,
  Trash2,
  Check,
} from "lucide-react";
import {
  Card,
  MenuRow,
  Metrics,
  PrimaryButton,
} from "@/components/business-ui";
import { Navigation } from "@/components/ui/Navigation";
import { Sheet } from "@/components/ui/Sheet";
import { useAppOrders } from "./useAppOrders";
import { Change, Chart } from "./Finance";
import { confirmed, summarize } from "./finance";
import { formatKZT } from "@/lib/format";
import type { Order } from "@/lib/types";
import type { AppScope } from "@/lib/tiyinApps";
import type { AppDesign, Block } from "@/lib/appDesign.server";
import {
  AppCatalog,
  CatalogForm,
  CatalogPreview,
  useAppCatalog,
  type LibraryContext,
} from "./AppCatalog";
import "./apps.css";

const tabs = [
  { id: "home", label: "Главная", icon: <Home /> },
  { id: "orders", label: "Заказы", icon: <ShoppingBag /> },
  { id: "design", label: "Приложение", icon: <Smartphone /> },
  { id: "manage", label: "Управление", icon: <Settings2 /> },
] as const;
type Route = "os" | "list" | (typeof tabs)[number]["id"];
const photos = ["Чашка «Дюна»", "Ваза «Тень»", "Гостиная", "Студия"];
function sample(id: string, name: string, shop: boolean, published = false) {
  const draft: AppDesign = {
    version: 1,
    theme: shop ? "clay" : "forest",
    menu: shop,
    pages: [
      {
        title: "Главная",
        blocks: [
          {
            kind: "cover",
            text: shop ? "Керамика ручной работы" : "Пространства для жизни",
            media: shop ? "0" : "2",
          },
          ...(shop
            ? []
            : [{ kind: "text" as const, text: "Дизайн интерьера · Алматы" }]),
        ],
      },
    ],
  };
  return { id, name, shop, draft, live: published ? draft : null };
}
type Item = ReturnType<typeof sample> & {
  revision?: number;
  published?: number | null;
  dirty?: boolean;
  conflict?: boolean;
  legacy?: boolean;
};
type Remote = Omit<Item, "draft"> & {
  business: string;
  draft: AppDesign | null;
};
const blank: AppDesign = {
  version: 1,
  menu: false,
  theme: "ocean",
  pages: [{ title: "Главная", blocks: [] }],
};
const emptyItem: Item = {
  id: "",
  name: "",
  shop: false,
  draft: blank,
  live: null,
};
const covers = ["sky", "sand", "pine"];
function fromServer(row: Remote): Item {
  const draft = row.draft ?? blank;
  return {
    ...row,
    draft,
    live: row.published && row.published === row.revision ? draft : row.live,
  };
}
export function useAppsWorkspace(
  business: string,
  fixtures?: Order[],
  changes?: Order[],
) {
  const demo = process.env.NODE_ENV === "development" && fixtures !== undefined;
  const [stored, setItems] = useState<Item[]>(() =>
    demo
      ? [
          sample("demo-shop", "Tamyr", true, true),
          sample("demo-studio", "Forma Studio", false, true),
        ]
      : [],
  );
  const items = stored.filter(
    (row) => demo || ("business" in row && row.business === business),
  );
  const [id, select] = useState(demo ? "demo-shop" : "");
  const [route, go] = useState<Route>("os");
  const [busy, setBusy] = useState(false),
    [warning, warn] = useState("");
  const [query, search] = useState("");
  const [archive, setArchive] = useState(false),
    [source, setSource] = useState("all");
  const current = items.find((x) => x.id === id) ?? emptyItem;
  const scope: AppScope = { business_id: business, app_id: id };
  const feed = useAppOrders(
    scope,
    !demo && !!current.id && (route === "home" || route === "orders"),
    changes,
  );
  const orders = !demo
    ? feed.rows
    : id === "demo-shop"
      ? (fixtures ?? []).filter(
          (o) => o.business_id === business && o.id.startsWith("demo-order-"),
        )
      : [];
  const epoch = useRef(0),
    running = useRef(false);
  useEffect(() => {
    if (!demo) {
      epoch.current++;
      running.current = false;
      setBusy(false);
      warn("");
      go("os");
      select("");
      setItems([]);
    }
  }, [business, demo]);
  useEffect(() => {
    if (!items.some((i) => i.dirty || i.conflict)) return;
    const prevent = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = true;
    };
    window.addEventListener("beforeunload", prevent);
    return () => window.removeEventListener("beforeunload", prevent);
  }, [items]);
  function enter(key: string) {
    select(key);
    search("");
    setArchive(false);
    setSource("all");
    go("home");
  }
  function update(patch: Partial<Pick<Item, "draft" | "live" | "name">>) {
    setItems((old) =>
      old.map((x) =>
        x.id === id
          ? { ...x, ...patch, ...(!demo && patch.draft ? { dirty: true } : {}) }
          : x,
      ),
    );
  }
  async function request(action: string, args: Record<string, unknown> = {}) {
    if (demo || running.current) return false;
    const stamp = epoch.current;
    running.current = true;
    setBusy(true);
    warn("");
    try {
      const {
        data: { session },
      } = await getSupabaseClient().auth.getSession();
      if (!session) throw Error();
      const read = action === "list" || action === "get";
      const resp = await fetch(
        "/api/dashboard/apps" +
          (read
            ? "?" +
              new URLSearchParams({ action, ...args } as Record<string, string>)
            : ""),
        {
          method: read ? "GET" : "POST",
          cache: "no-store",
          headers: {
            Authorization: "Bearer " + session.access_token,
            "Content-Type": "application/json",
            "X-Tiyin-Business": business,
          },
          body: read ? undefined : JSON.stringify({ action, ...args }),
        },
      );
      const body = await resp.json();
      if (stamp !== epoch.current) return false;
      if (resp.status === 409) {
        setItems((old) =>
          old.map((x) => (x.id === args.id ? { ...x, conflict: true } : x)),
        );
        return false;
      }
      if (resp.status === 422) {
        warn(
          "Проверьте текст, товары и файлы. Пустые названия, ссылки и недоступные файлы нельзя сохранять.",
        );
        return false;
      }
      if (!resp.ok) throw Error();
      if (action === "list") {
        if (!Array.isArray(body) || body.some((x) => x.business !== business))
          throw Error();
        setItems((old) =>
          body.map(
            (row) =>
              old.find((i) => i.id === row.id && (i.dirty || i.conflict)) ??
              fromServer(row),
          ),
        );
      } else {
        if (
          body.business !== business ||
          !body.id ||
          (action !== "create" && body.id !== args.id)
        )
          throw Error();
        const row = fromServer(body);
        setItems((old) =>
          action === "create"
            ? [...old, row]
            : old.map((x) => {
                if (x.id !== row.id) return x;
                if (action === "settings")
                  return { ...x, name: row.name, shop: row.shop };
                if (
                  (action === "save" || action === "publish") &&
                  x.draft !== current.draft
                )
                  return { ...row, draft: x.draft, dirty: true };
                return row;
              }),
        );
        if (action === "create" || action === "get") enter(row.id);
      }
      return true;
    } catch {
      if (stamp === epoch.current)
        warn(
          "Не удалось выполнить запрос. Проверьте подключение и доступ к сервису.",
        );
      return false;
    } finally {
      if (stamp === epoch.current) {
        running.current = false;
        setBusy(false);
      }
    }
  }
  function choose(key: string) {
    warn("");
    if (demo || items.find((x) => x.id === key && (x.dirty || x.conflict)))
      enter(key);
    else void request("get", { id: key });
  }
  async function create(name: string, shop: boolean) {
    if (!demo) return request("create", { name, shop });
    const item = sample("demo-" + crypto.randomUUID(), name, shop);
    setItems([...items, item]);
    enter(item.id);
    return true;
  }
  function back() {
    go(route === "home" ? "list" : "home");
  }
  function openList() {
    go("list");
    if (!demo) void request("list");
  }
  return {
    scope,
    current,
    items,
    route,
    go,
    choose,
    update,
    create,
    feed,
    orders,
    query,
    search,
    archive,
    setArchive,
    source,
    setSource,
    back,
    openList,
    request,
    demo,
    busy,
    warning,
  };
}
const tools = [
  ["Каталог", Store],
  ["Медиатека", Images],
  ["Страницы", Files],
  ["Блоки", Layers],
  ["Дизайн", Palette],
  ["Клиентское меню", Menu],
] as const;
const management = [
  ["Информация о приложении", Info, "Название и тип"],
  ["Оплата", WalletCards, "Способы оплаты и проверка чеков"],
  ["Доставка", Truck, "Курьеры и тарифы"],
  ["Бонусы", Gift, "Правила программы лояльности"],
  ["Клиенты", Users, "Клиенты этого приложения"],
  ["Регистрация", UserCheck, "Отдельный вход в приложение"],
  ["Продвижение", Megaphone, "Каналы привлечения"],
  ["Ссылки и QR", QrCode, "Адрес клиентского приложения"],
  ["Публикация", Globe, "Черновик и опубликованная версия"],
] as const;
function status(x: Item) {
  if (x.conflict) return "Конфликт версий";
  if (x.dirty) return "Не сохранено";
  if (x.revision !== undefined)
    return !x.published
      ? "Черновик"
      : x.revision === x.published
        ? "Опубликовано"
        : "Есть изменения";
  return !x.live
    ? "Черновик"
    : x.live === x.draft
      ? "Опубликовано"
      : "Есть изменения";
}
function Photo({ id }: { id?: string }) {
  if (id && covers.includes(id)) return <div className={"ta-photo ta-" + id} />;
  return (
    <div
      className="ta-photo"
      style={{
        backgroundPosition:
          (Number(id) % 2 ? "right" : "left") +
          " " +
          (Number(id) > 1 ? "bottom" : "top"),
      }}
    />
  );
}
export function AppsWorkspace({
  model: m,
  back,
  library,
}: {
  model: ReturnType<typeof useAppsWorkspace>;
  library: LibraryContext;
  back: () => void;
}) {
  const { current: x, route, go, update } = m,
    d = x.draft;
  const [panel, open] = useState(""),
    [name, input] = useState(""),
    [shop, kind] = useState(true),
    [page, select] = useState(0),
    [index, pick] = useState(0);
  const context = { business: m.scope.business_id, id: x.id };
  const media = useMedia(
    context,
    !m.demo &&
      (route === "design" ||
        panel === "Предпросмотр" ||
        panel === "Опубликованная версия"),
  );
  const [mediaMode, setMode] = useState<"cover" | "image" | "slide">("cover");
  const [newKind, setKind] = useState<"text" | "section">("text");
  const [form, edit] = useState<string | null>(null);
  const [notice, notify] = useState("");
  const catalog = useAppCatalog(
    m.scope,
    ["Предпросмотр", "Опубликованная версия", "Каталог"].includes(panel)
      ? panel
      : route === "design"
        ? "design"
        : "",
    m.demo,
    library.products,
  );
  const close = () => {
    open("");
    notify("");
  };
  const live = panel === "Опубликованная версия";
  const doc = live && x.live ? x.live : d;
  const at = doc.pages[page] ? page : 0;
  const active = doc.pages[at],
    blocks = active.blocks;
  const [days, period] = useState(7);
  const now = Date.now();
  const data = summarize(confirmed(m.orders, m.scope.business_id), days, now);
  const recent = m.orders.filter((o) => {
    const time = Date.parse(o.created_at);
    return time >= data.bins[0].time && time <= now;
  });
  function change(patch: Partial<AppDesign>) {
    update({ draft: { ...d, ...patch } });
  }
  function changePage(patch: Partial<typeof active>) {
    change({
      pages: d.pages.map((p, i) => (i === at ? { ...p, ...patch } : p)),
    });
  }
  function addBlock(b: Block) {
    if (
      blocks.length >= 32 &&
      !(b.kind === "cover" && blocks.some((q) => q.kind === "cover"))
    )
      return;
    changePage({
      blocks:
        b.kind === "cover"
          ? [b, ...blocks.filter((q) => q.kind !== "cover")]
          : [...blocks, b],
    });
    close();
  }
  function patchBlock(patch: Partial<Block>) {
    changePage({
      blocks: blocks.map((b, i) => (i === index ? { ...b, ...patch } : b)),
    });
  }
  function field(
    label: string,
    value: string,
    set: (s: string) => void,
    max = 40,
  ) {
    return (
      <label>
        {label}
        <input
          className="ta-input"
          maxLength={max}
          value={value}
          onChange={(e) => set(e.target.value.replace(/[<>]/g, ""))}
        />
      </label>
    );
  }
  function tool(title: string) {
    input("");
    if (title === "Медиатека") setMode("cover");
    open(title);
  }
  const preview = (
    <div
      className={"ta-client " + doc.theme}
      style={
        doc.accent
          ? ({ "--brand": doc.accent } as React.CSSProperties)
          : undefined
      }
    >
      <div className="tb-row">
        <strong className="tb-grow">{x.name}</strong>
        {doc.pages.length > 1 && (
          <select
            aria-label="Страница"
            value={at}
            onChange={(e) => select(Number(e.target.value))}
          >
            {doc.pages.map((p, i) => (
              <option key={i} value={i}>
                {p.title}
              </option>
            ))}
          </select>
        )}
      </div>
      {blocks.map((b, i) => {
        const visual = (block: Block) =>
          block.media && (m.demo || covers.includes(block.media)) ? (
            <Photo id={block.media} />
          ) : (
            <Visual asset={media.assets.find((a) => a.id === block.media)} />
          );
        if (b.kind === "product") {
          const product = catalog.visible.find((p) => p.id === b.product);
          return product ? (
            <div className="ta-feature" key={i}>
              <small>{b.text}</small>
              <div className="tb-row">
                <strong className="tb-grow">{product.name}</strong>
                {formatKZT(product.price)}
              </div>
            </div>
          ) : null;
        }
        if (b.kind === "slide") {
          if (blocks[i - 1]?.kind === "slide") return null;
          const slides = [];
          for (let j = i; blocks[j]?.kind === "slide"; j++)
            slides.push(
              <figure key={j}>
                {visual(blocks[j])}
                <figcaption>{blocks[j].text}</figcaption>
              </figure>,
            );
          return (
            <div key={i} className="ta-slides">
              {slides}
            </div>
          );
        }
        return (
          <div key={i} className={"ta-" + b.kind}>
            {b.media && visual(b)}
            {b.kind === "section" ? (
              <h3>{b.text}</h3>
            ) : (
              <strong>{b.text}</strong>
            )}
          </div>
        );
      })}
      {at === 0 && (doc.catalog ?? x.shop) && (
        <CatalogPreview catalog={catalog} />
      )}
      {doc.menu && doc.pages.some((p) => !p.hidden) && (
        <div className="ta-menu">
          {doc.pages.map((p, i) => (
            <button
              hidden={p.hidden}
              key={i}
              aria-pressed={i === at}
              onClick={() => select(i)}
            >
              {p.label || p.title}
            </button>
          ))}
        </div>
      )}
    </div>
  );
  const option = management.find(([title]) => title === panel);
  const publish = (
    <MenuRow
      icon={<Globe />}
      title="Публикация"
      description={status(x)}
      onClick={() => tool("Публикация")}
    />
  );
  return (
    <section className="ta-space tb-stack">
      <div className="tb-row">
        <button className="tb-icon" aria-label="Назад" onClick={back}>
          <ChevronLeft />
        </button>
        <div className="tb-grow">
          <small>TIYIN APPS{m.demo ? " · ДЕМО" : ""}</small>
          {route === "list" ? (
            <h1>Мои приложения</h1>
          ) : (
            <button className="ta-name" onClick={() => tool("Мои приложения")}>
              {x.name}
              <ChevronsUpDown size={17} />
            </button>
          )}
        </div>
        {route === "list" ? (
          <button
            className="tb-icon"
            aria-label="Создать приложение"
            onClick={() => tool("Создать приложение")}
          >
            <Plus />
          </button>
        ) : (
          <button
            className="tb-icon"
            aria-label="Клиентский предпросмотр"
            onClick={() => tool("Предпросмотр")}
          >
            <Eye />
          </button>
        )}
      </div>
      {m.busy && <p role="status">Загрузка…</p>}
      {m.warning && (
        <p role="alert">
          {m.warning}{" "}
          {route === "list" && <button onClick={m.openList}>Повторить</button>}
        </p>
      )}
      {route !== "list" && x.conflict && (
        <Card>
          <strong role="alert">
            На другом устройстве сохранена новая версия
          </strong>
          <p>
            Ваши изменения остались на этом устройстве. Скопируйте их перед
            загрузкой серверной версии.
          </p>
          <textarea
            className="ta-input"
            aria-label="Локальные изменения"
            readOnly
            value={JSON.stringify(d, null, 2)}
          />
          <button
            onClick={() => {
              if (
                window.confirm(
                  "Заменить локальные изменения серверной версией?",
                )
              )
                void m.request("get", { id: x.id });
            }}
          >
            Загрузить серверную версию
          </button>
        </Card>
      )}
      {route === "list" && (
        <>
          <p className="tb-muted">
            {m.demo
              ? "Демо-приложения и изменения доступны до перезагрузки страницы."
              : m.items.length
                ? "Выберите приложение для управления."
                : m.busy || m.warning
                  ? ""
                  : "Создайте первое приложение для вашего бизнеса."}
          </p>
          {m.items.map((item) => (
            <Card key={item.id}>
              <button
                aria-label={"Открыть " + item.name}
                className="ta-banner"
                onClick={() => m.choose(item.id)}
              >
                <Photo
                  id={
                    item.draft.pages[0].blocks.find((b) => b.kind === "cover")
                      ?.media ??
                    (m.demo
                      ? item.shop
                        ? "0"
                        : "2"
                      : item.shop
                        ? "sky"
                        : "pine")
                  }
                />
                <span>{status(item)}</span>
              </button>
              <MenuRow
                icon={item.shop ? <ShoppingBag /> : <Store />}
                title={item.name}
                description={
                  item.legacy
                    ? "Существующая витрина"
                    : item.shop
                      ? "Интернет-магазин"
                      : "Компания"
                }
                onClick={() => m.choose(item.id)}
              />
            </Card>
          ))}
          <PrimaryButton onClick={() => tool("Создать приложение")}>
            Создать приложение
          </PrimaryButton>
        </>
      )}
      {(route === "orders" || route === "home") && m.feed.loading && (
        <p role="status">Загрузка заказов…</p>
      )}
      {(route === "orders" || route === "home") && m.feed.failed && (
        <Card>
          <p role="alert">Не удалось загрузить заказы приложения.</p>
          <button className="tb-link" onClick={m.feed.retry}>
            Повторить
          </button>
        </Card>
      )}
      {route === "home" && (
        <div className="finance tb-stack">
          {!m.feed.loading && !m.feed.failed && (
            <>
              <Card>
                <div className="ui-segments grid grid-cols-3">
                  {[1, 7, 30].map((n, i) => (
                    <button
                      key={n}
                      aria-pressed={days === n}
                      onClick={() => period(n)}
                    >
                      {["Сегодня", "7 дней", "30 дней"][i]}
                    </button>
                  ))}
                </div>
                <span className="tb-muted">
                  Подтверждённые продажи{m.demo ? " · демо" : ""}
                </span>
                <strong className="tb-amount">{formatKZT(data.total)}</strong>
                <div>
                  <Change value={data.change} />
                  {data.change !== null && (
                    <small> · к предыдущему периоду</small>
                  )}
                </div>
                {data.rows.length ? (
                  <Chart
                    key={x.id + ":" + days + ":" + data.bins[0].time}
                    bins={data.bins}
                    days={days}
                  />
                ) : (
                  <p className="tb-muted">
                    {recent.length
                      ? "За период нет подтверждённых оплат"
                      : "За период нет заказов"}
                  </p>
                )}
                <Metrics
                  items={[
                    { label: "Заказы", value: recent.length },
                    { label: "Оплачено", value: data.rows.length },
                    {
                      label: "Средний чек",
                      value: data.rows.length
                        ? formatKZT(Math.round(data.total / data.rows.length))
                        : "—",
                    },
                  ]}
                />
              </Card>
              <Card>
                <strong>Статусы заказов</strong>
                <div className="ta-statuses">
                  {[
                    ["new", "Новые"],
                    ["in_progress", "В работе"],
                    ["done", "Выполнены"],
                    ["cancelled", "Отменены"],
                  ].map(([key, title]) => (
                    <div className="tb-row" key={key}>
                      <span className="tb-grow">{title}</span>
                      <strong>
                        {recent.filter((o) => o.status === key).length}
                      </strong>
                    </div>
                  ))}
                </div>
              </Card>
            </>
          )}
          <Card>
            <MenuRow
              icon={<ShoppingBag />}
              title="Все заказы"
              count={
                m.feed.loading || m.feed.failed ? undefined : m.orders.length
              }
              onClick={() => go("orders")}
            />
            <MenuRow
              icon={<PenLine />}
              title="Редактор приложения"
              onClick={() => go("design")}
            />
            {publish}
          </Card>
        </div>
      )}
      {route === "design" && (
        <>
          <div className="tb-row">
            <h2 className="tb-grow">Приложение</h2>
            <button className="ta-action" onClick={() => tool("Предпросмотр")}>
              Предпросмотр
            </button>
          </div>
          <div className="ta-tools">
            {tools.map(([title, Icon]) => (
              <button key={title} onClick={() => tool(title)}>
                <Icon size={21} />
                {title}
              </button>
            ))}
          </div>
          <PrimaryButton onClick={() => tool("Блоки")}>
            Редактировать
          </PrimaryButton>
          {!m.demo && (
            <PrimaryButton
              disabled={m.busy || x.conflict || (!x.dirty && !!x.revision)}
              onClick={() =>
                m.request("save", {
                  id: x.id,
                  expected: x.revision,
                  document: d,
                })
              }
            >
              {x.dirty || !x.revision
                ? "Сохранить черновик"
                : "Сохранено · версия " + x.revision}
            </PrimaryButton>
          )}
          <Card>{publish}</Card>
          {preview}
        </>
      )}
      {route === "manage" && (
        <>
          <h2>Управление</h2>
          <Card>
            {management.map(([title, Icon, description]) => (
              <MenuRow
                key={title}
                title={title}
                icon={<Icon />}
                description={description}
                onClick={() => {
                  kind(x.shop);
                  input(x.name);
                  open(title);
                }}
              />
            ))}
          </Card>
        </>
      )}
      {route !== "list" && (
        <Navigation
          label="Кабинет приложения"
          items={tabs}
          current={route}
          onSelect={go}
          className="tb-nav ta-dock"
        />
      )}
      {form !== null && !m.demo && (
        <CatalogForm
          catalog={catalog}
          library={library}
          initial={form}
          close={(message) => {
            edit(null);
            notify(message ?? "");
          }}
        />
      )}
      {panel && form === null && (
        <Sheet
          title={panel}
          close={close}
          busy={m.busy || (panel === "Каталог" && catalog.busy)}
        >
          <div className="ta-sheet tb-stack store-scroll">
            <h2>{panel}</h2>
            {m.warning && <p role="alert">{m.warning}</p>}
            <small>
              {m.demo ? "Демо · " : ""}
              {route === "list" ? "TIYIN APPS" : x.name}
            </small>
            {panel === "Мои приложения" && (
              <>
                {m.items.map((item) => (
                  <MenuRow
                    key={item.id}
                    icon={item.id === x.id ? <Check /> : <Smartphone />}
                    title={item.name}
                    description={status(item)}
                    onClick={() => {
                      close();
                      m.choose(item.id);
                    }}
                  />
                ))}
                <PrimaryButton
                  onClick={() => {
                    go("list");
                    close();
                  }}
                >
                  Все приложения
                </PrimaryButton>
              </>
            )}
            {panel === "Создать приложение" && (
              <>
                {field("Название", name, input)}
                <div className="ui-segments">
                  {["Магазин", "Компания"].map((t, i) => (
                    <button
                      key={t}
                      aria-pressed={shop === (i === 0)}
                      onClick={() => kind(!i)}
                    >
                      {t}
                    </button>
                  ))}
                </div>
                <PrimaryButton
                  disabled={m.busy || !name.trim()}
                  onClick={async () => {
                    if (await m.create(name.trim(), shop)) close();
                  }}
                >
                  Создать черновик
                </PrimaryButton>
              </>
            )}
            {(panel === "Предпросмотр" || live) && preview}
            {panel === "Блоки" && (
              <>
                <strong>{active.title}</strong>
                <BlockList
                  blocks={blocks}
                  save={(list) => changePage({ blocks: list })}
                  edit={(i) => {
                    pick(i);
                    input(blocks[i].text);
                    open("Изменить блок");
                  }}
                />
                {blocks.length >= 32 ? (
                  <p>На странице уже 32 блока</p>
                ) : (
                  <>
                    <div className="ta-add">
                      <button
                        onClick={() => {
                          setKind("section");
                          pick(blocks.length);
                          tool("Изменить блок");
                        }}
                      >
                        Заголовок секции
                      </button>
                      <button onClick={() => open("Товарный блок")}>
                        Товар или услуга
                      </button>
                      <button
                        onClick={() => {
                          setMode("image");
                          open("Медиатека");
                        }}
                      >
                        Фото и видео
                      </button>
                      <button
                        onClick={() => {
                          setMode("slide");
                          open("Медиатека");
                        }}
                      >
                        Слайд
                      </button>
                    </div>
                    <PrimaryButton
                      onClick={() => {
                        setKind("text");
                        pick(blocks.length);
                        tool("Изменить блок");
                      }}
                    >
                      Добавить текст
                    </PrimaryButton>
                  </>
                )}
                <MenuRow
                  icon={<Store />}
                  title="Весь каталог на главной"
                  description={(d.catalog ?? x.shop) ? "Включён" : "Выключен"}
                  onClick={() => change({ catalog: !(d.catalog ?? x.shop) })}
                />
              </>
            )}
            {panel === "Товарный блок" && (
              <>
                <p>Выберите позицию, опубликованную в этом приложении.</p>
                {catalog.visible.map((p) => (
                  <button
                    key={p.id}
                    onClick={() =>
                      addBlock({
                        kind: "product",
                        text: "Рекомендуем",
                        product: p.id,
                      })
                    }
                  >
                    {p.name} · {formatKZT(p.price)}
                  </button>
                ))}
                <button onClick={() => open("Каталог")}>Открыть каталог</button>
              </>
            )}
            {panel === "Изменить блок" && (
              <>
                {field("Текст", name, input, 160)}
                <PrimaryButton
                  disabled={m.busy || !name.trim()}
                  onClick={() => {
                    if (blocks[index]) patchBlock({ text: name.trim() });
                    else
                      changePage({
                        blocks: [
                          ...blocks,
                          { kind: newKind, text: name.trim() },
                        ],
                      });
                    close();
                  }}
                >
                  Готово
                </PrimaryButton>
              </>
            )}
            {panel === "Страницы" && (
              <>
                {d.pages.map((p, i) => (
                  <button
                    key={i}
                    onClick={() => {
                      select(i);
                      close();
                    }}
                  >
                    {p.title}
                    {at === i ? " ✓" : ""}
                  </button>
                ))}
                <PageEditor
                  pages={d.pages}
                  at={at}
                  menu={false}
                  save={(pages, i) => {
                    change({ pages });
                    select(i);
                  }}
                />
                {field("Новая страница", name, input)}
                <PrimaryButton
                  disabled={!name.trim() || d.pages.length >= 12}
                  onClick={() => {
                    change({
                      pages: [...d.pages, { title: name.trim(), blocks: [] }],
                    });
                    select(d.pages.length);
                    close();
                  }}
                >
                  Добавить страницу
                </PrimaryButton>
              </>
            )}
            {panel === "Медиатека" && (
              <>
                {!m.demo && (
                  <Library initial={mediaMode} model={media} add={addBlock} />
                )}
                <p>Готовые обложки</p>
                <div className="ta-gallery">
                  {(m.demo ? photos : ["Небо", "Песок", "Хвоя"]).map((t, i) => (
                    <button
                      key={t}
                      onClick={() => {
                        const cover = blocks.find((b) => b.kind === "cover");
                        addBlock({
                          kind: "cover",
                          text: cover?.text || t,
                          media: m.demo ? String(i) : covers[i],
                        });
                        close();
                      }}
                    >
                      <Photo id={m.demo ? String(i) : covers[i]} />
                      {t}
                    </button>
                  ))}
                </div>
              </>
            )}
            {panel === "Каталог" && (
              <>
                {notice && <p role="status">{notice}</p>}
                <AppCatalog
                  catalog={catalog}
                  demo={m.demo}
                  edit={(id) => edit(id ?? "")}
                />
              </>
            )}
            {panel === "Дизайн" && (
              <label className="tb-row">
                Цвет акцента
                <input
                  type="color"
                  value={
                    d.accent ??
                    { ocean: "#1477dd", clay: "#844e31", forest: "#25564b" }[
                      d.theme
                    ]
                  }
                  onChange={(e) => change({ accent: e.target.value })}
                />
              </label>
            )}
            {panel === "Дизайн" &&
              (["clay", "forest", "ocean"] as const).map((theme, i) => (
                <button
                  key={theme}
                  onClick={() => {
                    change({ theme, accent: undefined });
                    close();
                  }}
                >
                  {["Терракота", "Хвоя", "Океан"][i]}{" "}
                  {theme === d.theme ? "✓" : ""}
                </button>
              ))}
            {panel === "Клиентское меню" && (
              <MenuRow
                icon={<Menu />}
                title="Нижнее меню страниц"
                description={d.menu ? "Включено" : "Выключено"}
                onClick={() => change({ menu: !d.menu })}
              />
            )}
            {panel === "Клиентское меню" && d.menu && (
              <>
                <p>
                  Подписи и видимость пунктов. Порядок совпадает с порядком
                  страниц.
                </p>
                <PageEditor
                  pages={d.pages}
                  at={at}
                  menu
                  save={(pages, i) => {
                    change({ pages });
                    select(i);
                  }}
                />
              </>
            )}
            {panel === "История версий" && (
              <History
                scope={context}
                head={x.revision!}
                busy={m.busy || !!x.conflict}
                restore={async (document) => {
                  if (
                    await m.request("save", {
                      id: x.id,
                      expected: x.revision,
                      document,
                    })
                  ) {
                    select(0);
                    close();
                  }
                }}
              />
            )}
            {panel === "Публикация" && (
              <>
                <strong>{status(x)}</strong>
                {!m.demo && (
                  <p>
                    Публикация сохраняет версию в TIYIN APPS. Действующая
                    витрина не изменится.
                  </p>
                )}
                {!m.demo && (!x.revision || x.dirty) && (
                  <button
                    disabled={m.busy || x.conflict}
                    onClick={async () => {
                      await m.request("save", {
                        id: x.id,
                        expected: x.revision,
                        document: d,
                      });
                      close();
                    }}
                  >
                    Сохранить черновик
                  </button>
                )}
                <button onClick={() => open("Предпросмотр")}>
                  Посмотреть черновик
                </button>
                {!m.demo && (x.revision ?? 0) > 1 && (
                  <button
                    disabled={x.dirty || x.conflict}
                    onClick={() => open("История версий")}
                  >
                    История версий
                  </button>
                )}
                {x.live && (
                  <button onClick={() => open("Опубликованная версия")}>
                    Опубликованная версия
                  </button>
                )}
                <PrimaryButton
                  disabled={
                    x.live === d ||
                    m.busy ||
                    !!x.dirty ||
                    !!x.conflict ||
                    (!m.demo && !x.revision)
                  }
                  onClick={async () => {
                    if (m.demo) update({ live: d });
                    else
                      await m.request("publish", {
                        id: x.id,
                        expected: x.revision,
                      });
                    close();
                  }}
                >
                  {m.demo ? "Опубликовать в демо" : "Опубликовать версию"}
                </PrimaryButton>
              </>
            )}
            {panel === "Информация о приложении" && (
              <>
                {field("Название", name, input)}
                {!m.demo && (
                  <label>
                    Тип приложения
                    <select
                      className="ta-input"
                      value={shop ? "shop" : "company"}
                      onChange={(e) => kind(e.target.value === "shop")}
                    >
                      <option value="shop">Магазин</option>
                      <option value="company">Компания</option>
                    </select>
                  </label>
                )}
                <PrimaryButton
                  disabled={m.busy || !name.trim()}
                  onClick={async () => {
                    if (m.demo) update({ name: name.trim() });
                    else if (
                      !(await m.request("settings", {
                        id: x.id,
                        name: name.trim(),
                        shop,
                      }))
                    )
                      return;
                    close();
                  }}
                >
                  {m.demo ? "Сохранить в демо" : "Сохранить"}
                </PrimaryButton>
              </>
            )}
            {option &&
              panel !== "Публикация" &&
              panel !== "Информация о приложении" && (
                <>
                  <strong>{option[2]}</strong>
                  <p>
                    Подключение к сервису пока недоступно. Настройки бизнеса не
                    изменяются.
                  </p>
                </>
              )}
          </div>
        </Sheet>
      )}
    </section>
  );
}
