"use client";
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
import { Chart } from "./Finance";
import { confirmed, summarize } from "./finance";
import { formatKZT } from "@/lib/format";
import type { Order } from "@/lib/types";
import type { AppScope } from "@/lib/tiyinApps";
import type { AppDesign, Block } from "@/lib/appDesign.server";
import "./apps.css";

const tabs = [
  { id: "home", label: "Главная", icon: <Home /> },
  { id: "orders", label: "Заказы", icon: <ShoppingBag /> },
  { id: "design", label: "Приложение", icon: <Smartphone /> },
  { id: "manage", label: "Управление", icon: <Settings2 /> },
] as const;
type Route = "os" | "list" | (typeof tabs)[number]["id"];
const photos = ["Чашка «Дюна»", "Ваза «Тень»", "Гостиная", "Студия"];
const products: Block[] = photos
  .slice(0, 2)
  .map((text, i) => ({ kind: "product", text, media: String(i) }));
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
            ? products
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
export function useAppsWorkspace(business: string, fixtures?: Order[]) {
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
  const orders =
    id === "demo-shop"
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
}: {
  model: ReturnType<typeof useAppsWorkspace>;
  back: () => void;
}) {
  const { current: x, route, go, update } = m,
    d = x.draft;
  const [panel, open] = useState(""),
    [name, input] = useState(""),
    [shop, kind] = useState(true),
    [page, select] = useState(0),
    [index, pick] = useState(0);
  const close = () => open("");
  const live = panel === "Опубликованная версия";
  const doc = live && x.live ? x.live : d;
  const at = doc.pages[page] ? page : 0;
  const active = doc.pages[at],
    blocks = active.blocks;
  const data = summarize(
    confirmed(m.orders, m.scope.business_id),
    7,
    Date.now(),
  );
  function change(patch: Partial<AppDesign>) {
    update({ draft: { ...d, ...patch } });
  }
  function changePage(patch: Partial<typeof active>) {
    change({
      pages: d.pages.map((p, i) => (i === at ? { ...p, ...patch } : p)),
    });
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
    open(title);
  }
  const preview = (
    <div className={"ta-client " + doc.theme}>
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
      {blocks.map((b, i) => (
        <div key={i} className={"ta-" + b.kind}>
          {b.media !== undefined && <Photo id={b.media} />}
          <strong>{b.text}</strong>
        </div>
      ))}
      {doc.menu && (
        <div className="ta-menu">
          {doc.pages.map((p, i) => (
            <button key={i} aria-pressed={i === at} onClick={() => select(i)}>
              {p.title}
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
      {route === "home" && (
        <div className="finance tb-stack">
          <Card>
            <small>Оплачено за 7 дней{m.demo ? " · демо" : ""}</small>
            <strong className="tb-amount">
              {data.rows.length ? formatKZT(data.total) : "Нет данных"}
            </strong>
            {data.rows.length > 0 && (
              <Chart key={x.id} bins={data.bins} days={7} />
            )}
            <Metrics
              items={[
                { label: "Заказы", value: m.orders.length },
                { label: "Оплачено", value: data.rows.length },
              ]}
            />
          </Card>
          <Card>
            <MenuRow
              icon={<ShoppingBag />}
              title="Заказы"
              count={m.orders.length}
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
      {panel && (
        <Sheet title={panel} close={close} busy={m.busy}>
          <div className="ta-sheet tb-stack">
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
                {blocks.map((b, i) => (
                  <div className="tb-row" key={i}>
                    <button
                      className="tb-grow"
                      onClick={() => {
                        pick(i);
                        input(b.text);
                        open("Изменить блок");
                      }}
                    >
                      {b.text} ✎
                    </button>
                    {i > 0 && (
                      <button
                        aria-label="Поднять"
                        onClick={() => {
                          const list = [...blocks];
                          list.splice(i - 1, 0, ...list.splice(i, 1));
                          changePage({ blocks: list });
                        }}
                      >
                        <ArrowUp />
                      </button>
                    )}
                    <button
                      aria-label="Удалить"
                      onClick={() =>
                        changePage({ blocks: blocks.filter((_, j) => j !== i) })
                      }
                    >
                      <Trash2 size={18} />
                    </button>
                  </div>
                ))}
                <PrimaryButton
                  onClick={() => {
                    pick(blocks.length);
                    tool("Изменить блок");
                  }}
                >
                  Добавить текст
                </PrimaryButton>
                <button onClick={() => open("Медиатека")}>
                  Добавить обложку
                </button>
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
                          { kind: "text", text: name.trim() },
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
                <p>Выберите обложку для страницы</p>
                <div className="ta-gallery">
                  {(m.demo ? photos : ["Небо", "Песок", "Хвоя"]).map((t, i) => (
                    <button
                      key={t}
                      onClick={() => {
                        const cover = blocks.find((b) => b.kind === "cover");
                        changePage({
                          blocks: [
                            {
                              kind: "cover",
                              text: cover?.text || t,
                              media: m.demo ? String(i) : covers[i],
                            },
                            ...blocks.filter((b) => b.kind !== "cover"),
                          ],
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
                <p>
                  {m.demo
                    ? "Товары на странице «" + active.title + "»"
                    : "Публикация товаров из общего каталога пока недоступна."}
                </p>
                {m.demo &&
                  products.map((p) => {
                    const has = blocks.some(
                      (b) => b.kind === "product" && b.media === p.media,
                    );
                    return (
                      <MenuRow
                        key={p.media}
                        icon={has ? <Check /> : <Plus />}
                        title={p.text}
                        description={has ? "На странице" : "Добавить"}
                        onClick={() =>
                          changePage({
                            blocks: has
                              ? blocks.filter(
                                  (b) =>
                                    b.kind !== "product" || b.media !== p.media,
                                )
                              : [...blocks, p],
                          })
                        }
                      />
                    );
                  })}
              </>
            )}
            {panel === "Дизайн" &&
              (["clay", "forest", "ocean"] as const).map((theme, i) => (
                <button
                  key={theme}
                  onClick={() => {
                    change({ theme });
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
