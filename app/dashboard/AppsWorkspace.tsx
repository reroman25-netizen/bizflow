"use client";

import { Workspace as BlocksWorkspace } from "../design-system/blocks-studio/Workspace";
import { QRCodeSVG } from "qrcode.react";
import { useSections, SectionTabs } from "./SectionLibrary";
import { CatalogV2 } from "./CatalogV2";
import { Renderer } from "@/components/pwa/Renderer";
import { DeliveryAppOverview } from "./DeliveryAppOverview";
import { AppManagement, sections, pending } from "./AppManagement";
import { StorefrontTraffic } from "./StorefrontTraffic";
import { StorefrontTelegram } from "./StorefrontTelegram";
import { Library, History, PageEditor, useMedia } from "./AppStudio";
import { getSupabaseClient } from "@/lib/supabaseClient";
import { useCallback, useState, useEffect, useRef } from "react";
import {
  Bot,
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
  BarChart3,
  Trash2,
  Undo2,
  Check,
} from "lucide-react";
import {
  Card,
  MenuRow,
  Metrics,
  PrimaryButton,
} from "@/components/business-ui";
import { Button } from "@/components/ui/Button";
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
  useAppCatalog,
  type LibraryContext,
} from "./AppCatalog";
import "./apps.css";
import { CollectionSettings, collection } from "./CollectionSettings";
import { names } from "@/components/pwa/Collections";
import type { Collection } from "@/lib/appDesign.server";
import { getProductPhotos } from "@/lib/storeProduct";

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
  blocksWorkspace?: boolean;
  logoUrl?: string;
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
  const [route, setRoute] = useState<Route>("os");
  const offsets = useRef(new Map<string, number>());
  const screen = id + ":" + route;
  const navigation = useRef(false);
  const previewBack = useRef<(() => boolean) | null>(null);
  const connectPreviewBack = useCallback((handler: (() => boolean) | null) => {
    previewBack.current = handler;
  }, []);
  const integration = items.some((item) => item.blocksWorkspace);
  function go(next: Route) {
    if (next === route) return;
    if (integration) {
      offsets.current.set(screen, window.scrollY);
      navigation.current = true;
    }
    setRoute(next);
  }
  useEffect(() => {
    if (!navigation.current) return;
    navigation.current = false;
    const task = requestAnimationFrame(() => {
      window.scrollTo({top: offsets.current.get(screen) ?? 0, behavior: "instant"});
    });
    return () => cancelAnimationFrame(task);
  }, [screen]);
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
      setRoute("os");
      offsets.current.clear();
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
    if (integration) {
      offsets.current.set(screen, window.scrollY);
      navigation.current = true;
    }
    select(key);
    search("");
    setArchive(false);
    setSource("all");
    setRoute("home");
  }
  function update(
    patch: Partial<Pick<Item, "draft" | "live" | "name" | "shop">>,
  ) {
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
                if (
                  (action === "save" || action === "publish") &&
                  x.draft !== current.draft
                )
                  return { ...row, logoUrl: x.logoUrl, draft: x.draft, dirty: true };
                return { ...row, logoUrl: x.logoUrl };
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
  async function choose(key: string) {
    warn("");
    if (demo || items.find((x) => x.id === key && (x.dirty || x.conflict))) {
      enter(key);
      return true;
    }
    return request("get", { id: key });
  }
  async function create(name: string, shop: boolean, starter: string) {
    if (!demo) return request("create", { name, shop, starter });
    const item = sample("demo-" + crypto.randomUUID(), name, shop);
    item.draft.catalog = false;
    item.draft.pages[0].blocks =
      starter === "store"
        ? [
            collection("slides"),
            collection("categories"),
            collection("products"),
          ]
        : starter === "products"
          ? [collection("products")]
          : [collection("gallery"), collection("services")];
    setItems([...items, item]);
    enter(item.id);
    return true;
  }
  function back() {
    if (route === "design" && previewBack.current?.()) return;
    go(route === "home" ? "list" : "home");
  }
  function openList() {
    go("list");
    if (!demo) void request("list");
  }
  return {
    scope,
    integration,
    connectPreviewBack,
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
const management = [
  ["Информация о приложении", Info, "Название и тип"],
  ["Оплата", WalletCards, "TIYIN PAY и оплата при получении"],
  ["Доставка", Truck, "Курьеры и тарифы"],
  ["Бонусы", Gift, "Участие в программе бизнеса"],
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
  visible = true,
  startCreate,
  onCreateShown,
  finance,
  clients,
}: {
  model: ReturnType<typeof useAppsWorkspace>;
  library: LibraryContext;
  back: () => void;
  visible?: boolean;
  startCreate?: boolean;
  onCreateShown?: () => void;
  finance: () => void;
  clients: () => void;
}) {
  const previewHost =
    typeof window !== "undefined" && location.pathname.startsWith("/pwa51/");
  const link = previewHost
    ? location.origin + "/pwa51/a" + m.scope.app_id.replaceAll("-", "")
    : typeof window !== "undefined" &&
        process.env.NEXT_PUBLIC_TIYIN_APPS === "1"
      ? location.origin + "/apps/" + m.scope.app_id
      : "";
  const { current: x, route, go, update } = m,
    raw = x.draft;
  const blocksMode = x.blocksWorkspace === true && !m.demo;
  const [logos, setLogos] = useState<Record<string, string | undefined>>({});
  const rememberLogo = useCallback((app: string, logo: string | undefined) => {
    setLogos((old) => old[app] === logo ? old : { ...old, [app]: logo });
  }, []);
  const [visited, visit] = useState<string[]>([]);
  useEffect(() => {
    if (blocksMode && route === "design")
      visit((old) => old.includes(x.id) ? old : [...old, x.id]);
  }, [blocksMode, route, x.id]);
  useEffect(() => {
    open("");
    edit(null);
    notify("");
  }, [x.id]);
  const d =
    x.shop &&
    raw.pages.length === 1 &&
    !raw.pages[0].blocks.length &&
    raw.catalog !== false
      ? {
          ...raw,
          menu: true,
          pages: [
            {
              ...raw.pages[0],
              blocks: [
                collection("slides"),
                collection("categories"),
                collection("products"),
              ],
            },
          ],
        }
      : raw;
  const shortcuts = d.shortcuts ?? {
    labels: ["Каталог", "Корзина", "Профиль"],
    cart: true,
    catalog: true,
  };
  const [panel, open] = useState(""),
    [name, input] = useState(""),
    [shop, kind] = useState(true),
    [page, select] = useState(0),
    [index, pick] = useState(0);
  const context = { business: m.scope.business_id, id: x.id };
  const media = useMedia(
    context,
    !m.demo &&
      (!blocksMode && route === "design" ||
        panel === "Предпросмотр" ||
        panel === "Опубликованная версия"),
    true,
  );
  const [mediaMode, setMode] = useState<"cover" | "image" | "slide">("cover");
  const [newBlock, setNewBlock] = useState(() => collection("products"));
  const [cell, setCell] = useState(0);
  const [chosen, setChosen] = useState<string[]>([]);
  const [starter, setStarter] = useState("store");
  const [form, edit] = useState<string | null>(null);
  const [notice, notify] = useState("");
  const catalog = useAppCatalog(
    m.scope,
    ["Предпросмотр", "Опубликованная версия", "Каталог"].includes(panel)
      ? panel
      : !blocksMode && route === "design"
        ? "design"
        : "",
    m.demo,
    library.products,
  );
  const close = () => {
    if (panel === "Общий каталог" && !m.demo) {
      if (!blocksMode) void catalog.load();
      media.refresh();
    }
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
  const [undo, setUndo] = useState<{ draft: AppDesign; page: number }[]>([]);
  useEffect(() => {
    setUndo([]);
  }, [x.revision, x.id]);
  function change(patch: Partial<AppDesign>) {
    setUndo((last) => [...last.slice(-14), { draft: d, page: at }]);
    update({ draft: { ...d, ...patch } });
  }
  function changePage(patch: Partial<typeof active>) {
    change({
      ...(patch.blocks?.length === 0 ? { catalog: false } : {}),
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
    if (title === "Каталог") pick(-1);
    open(title);
  }
  useEffect(() => {
    if (!startCreate || route !== "list") return;
    input("");
    open("Создать приложение");
    onCreateShown?.();
  }, [startCreate, route, onCreateShown]);
  const group = blocks[index]?.group;
  const lib = useSections(
    m.scope.business_id,
    !m.demo && panel === "Наполнить блок",
  );
  const [section, sectionAt] = useState(-1);
  const chosenSection = lib.sections[section];
  function categoryIcon(id: string) {
    const key = (chosenSection ? [chosenSection] : lib.sections).find((s) =>
      s.categories.includes(id),
    )?.icons?.[id];
    return key
      ? media.assets.find((a) => a.id === key && !a.archived)
      : undefined;
  }
  const [source, sourceAt] = useState("");
  const [shortcut, setShortcut] = useState(-1);
  const [label, setLabel] = useState("");
  function startFill(i: number) {
    pick(i);
    input("");
    setChosen([]);
    notify("");
    sectionAt(-1);
    setWithCategoryProducts(false);
    sourceAt("");
    open("Наполнить блок");
  }
  function append(
    ids: string[],
    caption?: string,
    ratio?: number,
    librarySlide?: string,
  ) {
    if (!group) return;
    const extra = ids.filter((id) => !group.items.some((it) => it.id === id));
    if (!extra.length || extra.length + group.items.length > 80) {
      notify("Уже добавлено или достигнут лимит 80 карточек.");
      return;
    }
    patchBlock({
      group: {
        ...group,
        items: [
          ...group.items,
          ...extra.map((id) => ({
            id,
            ...(ratio !== undefined ? { ratio: ratio as 0 | 1 | 2 | 3 } : {}),
            ...(group.type === "categories" && categoryIcon(id)
              ? { icon: categoryIcon(id)!.id }
              : {}),
            ...(caption ? { caption } : {}),
            ...(librarySlide ? { librarySlide } : {}),
          })),
        ],
      },
    });
    close();
  }
  const options = Array.from(
    new Map(
      (group?.type === "categories"
        ? catalog.visible
        : catalog.products.filter((p) => p.is_available)
      )
        .filter((p) => !chosenSection || chosenSection.products.includes(p.id))
        .flatMap((p) => {
          const category = group?.type === "categories";
          if (
            !category &&
            (p.item_type === "service") !== (group?.type === "services")
          )
            return [];
          const id = category ? p.category : p.id;
          if (!id) return [];
          const src = media.assets.find(
            (a) => a.kind === "image" && a.url === getProductPhotos(p)[0],
          )?.url;
          return [
            [
              id,
              {
                id,
                src,
                title: category ? id : p.name + " · " + formatKZT(p.price),
              },
            ] as const,
          ];
        }),
    ).values(),
  );
  if (group?.type === "categories")
    for (const s of chosenSection ? [chosenSection] : lib.sections)
      for (const id of s.categories)
        if (!options.some((o) => o.id === id))
          options.push({ id, title: id, src: undefined });
  const [withCategoryProducts, setWithCategoryProducts] = useState(false);
  const attachedCategoryItems =
    group?.type === "categories" && withCategoryProducts
      ? catalog.products.filter(
          (p) =>
            p.is_available &&
            chosen.includes(p.category) &&
            (!chosenSection || chosenSection.products.includes(p.id)),
        )
      : [];
  const needsPlacement =
    group && ["services", "products"].includes(group.type)
      ? chosen.filter((id) => !catalog.selected.includes(id))
      : attachedCategoryItems
          .map((p) => p.id)
          .filter((id) => !catalog.selected.includes(id));
  const preview = (
    <Renderer
      key={x.id}
      editor={
        panel === "Предпросмотр" || live
          ? undefined
          : {
              menu: () => {
                setShortcut(-1);
                tool("Клиентское меню");
              },
              extra: (
                <button
                  className="ta-new-block"
                  disabled={blocks.length >= 32}
                  onClick={() => tool("Добавить блок")}
                >
                  <Plus size={18} />
                  Добавить блок
                </button>
              ),
              save: (list) => changePage({ blocks: list }),
              add: (i) => startFill(i),
              settings: (i) => {
                pick(i);
                input(blocks[i].text);
                open(blocks[i].group ? "Настроить блок" : "Изменить блок");
              },
              item: (i, j) => {
                pick(i);
                setCell(j);
                input(blocks[i].group?.items[j]?.caption ?? "");
                open("Карточка");
              },
            }
      }
      mode={panel === "Предпросмотр" || live ? "preview" : "edit"}
      page={at}
      onPage={select}
      view={{
        name: x.name,
        profile: media.profile,
        design: doc,
        assets: media.assets,
        products: catalog.visible,
        shop: x.shop,
      }}
      busy={catalog.busy}
      error={catalog.error || media.error}
      placeholder={(id) =>
        m.demo || covers.includes(id) ? <Photo id={id} /> : null
      }
    />
  );
  const [configBusy, lockConfig] = useState(false);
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
      {blocksMode && route !== "list" ? (
        <div className="ta-app-header">
          <Button size="icon" variant="ghost" aria-label="Назад" onClick={back}>
            <ChevronLeft size={20} />
          </Button>
          <Button variant="ghost" className="ta-name ta-app-switch" aria-haspopup="dialog"
            onClick={() => tool("Мои приложения")}>
            <span className="ta-app-logo" aria-hidden="true">
              {logos[x.id] ? <img src={logos[x.id]} alt="" /> : x.name.slice(0, 1)}
            </span>
            <span className="ta-app-name">{x.name}</span>
            <ChevronsUpDown size={16} />
          </Button>
          <small className="ta-app-brand">TIYIN APPS</small>
        </div>
      ) : (
        <div className="tb-row">
          <button className="tb-icon" aria-label="Назад" onClick={back}>
            <ChevronLeft />
          </button>
          <div className="tb-grow">
            <small>
              {!blocksMode && route === "design" && !m.demo && x.revision && !x.dirty
                ? "Сохранено · версия " + x.revision
                : m.demo
                  ? "TIYIN APPS · ДЕМО"
                  : "TIYIN APPS"}
            </small>
            {route === "list" ? (
              <h1>Мои приложения</h1>
            ) : (
              <button className="ta-name" onClick={() => tool("Мои приложения")}>
                {x.name}
                <ChevronsUpDown size={17} />
              </button>
            )}
          </div>
          {!blocksMode && route === "design" && undo.length > 0 && (
            <button
              className="tb-icon"
              aria-label="Отменить изменение оформления"
              disabled={m.busy}
              onClick={() => {
                const step = undo[undo.length - 1];
                update({ draft: step.draft });
                select(step.page);
                setUndo(undo.slice(0, -1));
              }}
            >
              <Undo2 size={17} />
            </button>
          )}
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
          {!blocksMode && route === "design" && (
            <button className="ta-publish" onClick={() => tool("Публикация")}>
              Опубликовать
            </button>
          )}
        </div>
      )}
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
              title={blocksMode ? "Витрина" : "Редактор приложения"}
              onClick={() => go("design")}
            />
            {blocksMode ? <>
              <MenuRow icon={<Store />} title="Товары и услуги" onClick={() => tool("Общий каталог")} />
              <MenuRow icon={<WalletCards />} title="Финансы" description="Финансы бизнеса" onClick={finance} />
              <MenuRow icon={<Users />} title="Клиенты" description="База бизнеса" onClick={clients} />
              {management.filter(([title]) => ["Оплата", "Доставка", "Информация о приложении"].includes(title)).map(([title, Icon]) => (
                <MenuRow key={title} icon={<Icon />} title={title === "Информация о приложении" ? "Настройки PWA" : title}
                  onClick={() => tool(title)} />
              ))}
            </> : publish}
          </Card>
        </div>
      )}
      {!blocksMode && route === "design" && (
        <>
          <div className="ta-studio-bar">
            <button onClick={() => tool("Общий каталог")}>
              <Store size={17} />
              Каталог
            </button>
            <button onClick={() => tool("Дизайн")}>
              <Palette size={17} />
              Дизайн
            </button>
            <button
              disabled={blocks.length >= 32}
              onClick={() => tool("Добавить блок")}
            >
              <Plus size={17} />
              Блок
            </button>
            <button aria-label="Ещё" onClick={() => tool("Инструменты")}>
              •••
            </button>
          </div>
          {!m.demo && (x.dirty || !x.revision) && (
            <button
              className="ta-save"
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
            </button>
          )}
          {preview}
        </>
      )}
      {m.items.filter((item) => item.blocksWorkspace && (visited.includes(item.id) ||
        (item.id === x.id && route === "design"))).map((item) => {
          const active = visible && item.id === x.id && route === "design";
          return <div key={item.id} hidden={!active}>
            <BlocksWorkspace
              app={item.id} embedded activeScreen={active && !panel}
              connectBack={active ? m.connectPreviewBack : undefined}
              onLogo={rememberLogo}
            />
          </div>;
      })}
      {route === "manage" && (
        <>
          <h2>Управление</h2>
          {notice && (
            <p role="status" className="am-scope">
              {notice}
            </p>
          )}
          <Card>
            {management.filter(([title]) => !blocksMode || title !== "Публикация").map(([title, Icon, description]) => (
              <MenuRow
                key={title}
                title={title === "Информация о приложении" ? "О витрине" : title}
                icon={<Icon />}
                description={
                  pending[title] && !(link && title === "Ссылки и QR")
                    ? "Ожидает подключения"
                    : title === "Информация о приложении" ? "Название, логотип и контакты" : description
                }
                onClick={() => {
                  notify("");
                  kind(x.shop);
                  input(x.name);
                  open(title);
                }}
              />
            ))}
            {link && !m.demo && !previewHost && (
              <MenuRow title="Статистика витрины" icon={<BarChart3 />}
                description="Переходы и источники" onClick={() => tool("Статистика витрины")} />
            )}
          </Card>
        </>
      )}
      {route !== "list" && (
        <Navigation
          label="Кабинет приложения"
          items={blocksMode ? tabs.map((tab) => tab.id === "design" ? { ...tab, label: "Витрина" } : tab) : tabs}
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
          title={panel === "Информация о приложении" ? "О витрине" : panel}
          close={close}
          busy={
            configBusy ||
            m.busy ||
            (["Каталог", "Наполнить блок"].includes(panel) && catalog.busy)
          }
        >
          <div className="ta-sheet tb-stack store-scroll">
            {panel !== "Общий каталог" && (
              <h2>{panel === "Наполнить блок" ? "Добавить" : panel}</h2>
            )}
            {m.warning && <p role="alert">{m.warning}</p>}
            <small>
              {m.demo ? "Демо · " : ""}
              {route === "list" ? "TIYIN APPS" : x.name}
            </small>
            {panel === "Инструменты" && (
              <>
                <MenuRow
                  title="Страницы"
                  description={active.title}
                  icon={<Files />}
                  onClick={() => tool("Страницы")}
                />
                <MenuRow
                  title="История версий"
                  icon={<Layers />}
                  onClick={() => tool("История версий")}
                />
                <MenuRow
                  title="Показ товаров в приложении"
                  icon={<Store />}
                  onClick={() => tool("Каталог")}
                />
              </>
            )}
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
                <label>
                  С чего начать
                  <select
                    className="ta-input"
                    value={starter}
                    onChange={(e) => setStarter(e.target.value)}
                  >
                    <option value="store">
                      Магазин · слайды, категории и товары
                    </option>
                    <option value="products">Только товары</option>
                    <option value="services">Услуги с корзиной</option>
                    <option value="company">Компания без корзины</option>
                  </select>
                </label>
                <PrimaryButton
                  disabled={m.busy || !name.trim()}
                  onClick={async () => {
                    if (
                      await m.create(
                        name.trim(),
                        starter !== "company",
                        starter,
                      )
                    )
                      close();
                  }}
                >
                  Создать черновик
                </PrimaryButton>
              </>
            )}
            {(panel === "Предпросмотр" || live) && preview}
            {panel === "Добавить блок" && (
              <>
                {(
                  [
                    "products",
                    "services",
                    "slides",
                    "gallery",
                    "categories",
                  ] as const
                ).map((k, i) => {
                  const Icon = [ShoppingBag, Gift, Layers, Images, Store][i];
                  return (
                    <MenuRow
                      key={k}
                      icon={<Icon />}
                      title={names[k]}
                      description={
                        [
                          "Подборка из каталога",
                          "Например, стрижки или ремонт",
                          "Баннер или карусель",
                          "Фотографии и ролики",
                          "Иконки с названиями",
                        ][i]
                      }
                      onClick={() => {
                        pick(blocks.length);
                        setNewBlock(collection(k));
                        open("Настроить блок");
                      }}
                    />
                  );
                })}
              </>
            )}
            {panel === "Настроить блок" &&
              (blocks[index] ?? newBlock).group && (
                <CollectionSettings
                  initial={blocks[index] ?? newBlock}
                  save={(b) => {
                    const next = blocks.slice();
                    next[index] = b;
                    changePage({ blocks: next });
                    if (!blocks[index]) startFill(index);
                    else close();
                  }}
                  remove={
                    blocks[index]
                      ? () => {
                          changePage({
                            blocks: blocks.filter((_, i) => i !== index),
                          });
                          close();
                        }
                      : undefined
                  }
                />
              )}
            {panel === "Наполнить блок" && group && (
              <>
                <strong>{blocks[index].text}</strong>
                {!m.demo && !source && (
                  <>
                    <PrimaryButton onClick={() => sourceAt("catalog")}>
                      Взять из каталога
                    </PrimaryButton>
                    <MenuRow
                      title={
                        group.type === "slides" || group.type === "gallery"
                          ? "Загрузить фото или видео"
                          : group.type === "categories"
                            ? "Создать категорию"
                            : "Создать на месте"
                      }
                      icon={<Plus />}
                      onClick={() => {
                        if (group.type === "categories") sourceAt("category");
                        else if (
                          group.type === "slides" ||
                          group.type === "gallery"
                        )
                          sourceAt("upload");
                        else {
                          sourceAt("catalog");
                          edit("");
                        }
                      }}
                    />
                  </>
                )}
                {source === "catalog" && (
                  <>
                    <SectionTabs
                      sections={lib.sections}
                      index={section}
                      choose={(i) => {
                        sectionAt(i);
                        setChosen([]);
                      }}
                    />
                    {lib.error && <p role="alert">{lib.error}</p>}
                  </>
                )}
                {source === "category" && (
                  <>
                    {field("Название категории", name, input, 60)}
                    <PrimaryButton
                      disabled={!name.trim()}
                      onClick={() => append([name.trim()])}
                    >
                      Добавить категорию
                    </PrimaryButton>
                  </>
                )}
                {(m.demo || (source && source !== "category")) && (
                  <>
                    {group.type === "slides" || group.type === "gallery" ? (
                      <>
                        {source === "catalog" && (
                          <div className="ta-choices">
                            {(chosenSection ? [chosenSection] : lib.sections)
                              .flatMap((s) => s.slides)
                              .map((v, i) => {
                                const a = media.assets.find(
                                  (a) => a.id === v.id && !a.archived,
                                );
                                if (!a) return null;
                                const caption = [
                                  v.title,
                                  v.price && formatKZT(+v.price),
                                ]
                                  .filter(Boolean)
                                  .join(" · ");
                                return (
                                  <button
                                    key={i}
                                    onClick={() =>
                                      append(
                                        [v.id],
                                        v.key ? undefined : caption,
                                        v.ratio,
                                        v.key,
                                      )
                                    }
                                  >
                                    {a.kind === "video" ? (
                                      <video muted playsInline src={a.url} />
                                    ) : (
                                      <img alt="" src={a.url} />
                                    )}
                                    {caption || "Слайд"}
                                  </button>
                                );
                              })}
                            {catalog.products
                              .filter(
                                (p) =>
                                  !chosenSection ||
                                  chosenSection.products.includes(p.id),
                              )
                              .map((p) => {
                                const a = media.assets.find(
                                  (a) =>
                                    !a.archived &&
                                    a.url === getProductPhotos(p)[0],
                                );
                                if (!a) return null;
                                const caption =
                                  p.name + " · " + formatKZT(p.price);
                                return (
                                  <button
                                    key={p.id}
                                    onClick={() =>
                                      append([a.id], caption.slice(0, 160))
                                    }
                                  >
                                    <img alt="" src={a.url} />
                                    {caption}
                                  </button>
                                );
                              })}
                          </div>
                        )}
                        {!m.demo && (source === "upload" || !chosenSection) && (
                          <Library
                            initial={
                              group.type === "slides" ? "slide" : "image"
                            }
                            model={media}
                            direct={source === "upload"}
                            add={(b) => {
                              if (b.media) append([b.media]);
                            }}
                          />
                        )}
                        {m.demo &&
                          covers.map((v, i) => (
                            <button key={v} onClick={() => append([v])}>
                              <Photo id={String(i)} />
                              Выбрать
                            </button>
                          ))}
                      </>
                    ) : (
                      <>
                        <p>
                          Выберите из общего каталога. Можно отметить несколько
                          карточек.
                        </p>
                        <input
                          type="search"
                          className="ta-input"
                          value={name}
                          placeholder="Поиск по каталогу"
                          onChange={(e) => input(e.target.value)}
                        />
                        <div className="ta-choices">
                          {options
                            .filter((o) =>
                              o.title
                                .toLowerCase()
                                .includes(name.toLowerCase()),
                            )
                            .map((o) => (
                              <button
                                key={o.id}
                                disabled={group.items.some(
                                  (it) => it.id === o.id,
                                )}
                                aria-pressed={chosen.includes(o.id)}
                                onClick={() =>
                                  setChosen(
                                    chosen.includes(o.id)
                                      ? chosen.filter((id) => id !== o.id)
                                      : [...chosen, o.id],
                                  )
                                }
                              >
                                {group.type === "categories" &&
                                categoryIcon(o.id) ? (
                                  <img alt="" src={categoryIcon(o.id)!.url} />
                                ) : o.src ? (
                                  <img src={o.src} alt="" />
                                ) : (
                                  <ShoppingBag />
                                )}
                                {o.title}
                                {group.type !== "categories" &&
                                  !catalog.selected.includes(o.id) && (
                                    <small>Не показано</small>
                                  )}
                                {chosen.includes(o.id) ||
                                group.items.some((it) => it.id === o.id) ? (
                                  <Check />
                                ) : null}
                              </button>
                            ))}
                        </div>
                        {catalog.error && <p role="alert">{catalog.error}</p>}
                        {!options.length && !catalog.busy && (
                          <p>
                            Включите показ в каталоге приложения.
                            {group.type === "categories"
                              ? " Категория берётся из карточки товара."
                              : ""}
                          </p>
                        )}
                        {group.type === "categories" && (
                          <label className="tb-row">
                            <input
                              type="checkbox"
                              checked={withCategoryProducts}
                              onChange={(e) =>
                                setWithCategoryProducts(e.target.checked)
                              }
                            />{" "}
                            Подключить текущие товары категории
                          </label>
                        )}
                        {!!needsPlacement.length && (
                          <p>
                            Показ в «{x.name}» включится сразу для{" "}
                            {needsPlacement.length} поз. Если опубликован весь
                            каталог, клиенты увидят их до публикации блока.
                          </p>
                        )}
                        <PrimaryButton
                          disabled={
                            catalog.busy ||
                            !chosen.length ||
                            chosen.length + group.items.length > 80
                          }
                          onClick={async () => {
                            let linked = blocks;
                            if (attachedCategoryItems.length) {
                              linked = blocks.map((b, i) =>
                                i === index
                                  ? {
                                      ...b,
                                      group: {
                                        ...group,
                                        items: [
                                          ...group.items,
                                          ...chosen.map((id) => ({
                                            id,
                                            ...(categoryIcon(id)
                                              ? { icon: categoryIcon(id)!.id }
                                              : {}),
                                          })),
                                        ],
                                      },
                                    }
                                  : b,
                              );
                              for (const type of [
                                "products",
                                "services",
                              ] as const) {
                                const ids = attachedCategoryItems
                                  .filter(
                                    (p) =>
                                      (p.item_type === "service") ===
                                      (type === "services"),
                                  )
                                  .map((p) => p.id);
                                if (!ids.length) continue;
                                const i = linked.findIndex(
                                  (b) => b.group?.type === type,
                                );
                                if (i === -1) {
                                  const b = collection(type);
                                  linked = [
                                    ...linked,
                                    {
                                      ...b,
                                      group: {
                                        ...b.group!,
                                        items: ids.map((id) => ({ id })),
                                      },
                                    },
                                  ];
                                } else {
                                  linked = linked.map((b, j) =>
                                    j !== i
                                      ? b
                                      : {
                                          ...b,
                                          group: {
                                            ...b.group!,
                                            items: [
                                              ...b.group!.items,
                                              ...ids
                                                .filter(
                                                  (id) =>
                                                    !b.group!.items.some(
                                                      (v) => v.id === id,
                                                    ),
                                                )
                                                .map((id) => ({ id })),
                                            ],
                                          },
                                        },
                                  );
                                }
                              }
                              if (
                                linked.length > 32 ||
                                linked.some(
                                  (b) => (b.group?.items.length ?? 0) > 80,
                                )
                              ) {
                                notify(
                                  "Слишком много позиций для одного блока",
                                );
                                return;
                              }
                            }
                            if (
                              needsPlacement.length &&
                              !(await catalog.include(needsPlacement))
                            )
                              return;
                            if (attachedCategoryItems.length) {
                              changePage({ blocks: linked });
                              close();
                            } else append(chosen);
                          }}
                        >
                          {needsPlacement.length
                            ? "Включить показ и добавить"
                            : "Добавить на витрину"}{" "}
                          · {chosen.length}
                        </PrimaryButton>
                        {!m.demo && (
                          <MenuRow
                            title="Создать товар или услугу"
                            icon={<Plus />}
                            description="Выберите новую позицию после сохранения"
                            onClick={() => {
                              input("");
                              edit("");
                            }}
                          />
                        )}
                        <MenuRow
                          title="Общий каталог"
                          icon={<Store />}
                          description="Выбрать, что показывать в приложении"
                          onClick={() => open("Каталог")}
                        />
                      </>
                    )}
                    {notice && <p role="alert">{notice}</p>}
                  </>
                )}
              </>
            )}
            {panel === "Карточка" && group && group.items[cell] && (
              <>
                {group.type === "gallery" || group.type === "slides" ? (
                  <>
                    {field("Подпись к фото или видео", name, input, 160)}
                    <PrimaryButton
                      onClick={() => {
                        patchBlock({
                          group: {
                            ...group,
                            items: group.items.map((v, i) =>
                              i === cell
                                ? {
                                    id: v.id,
                                    ratio: v.ratio,
                                    ...(name.trim()
                                      ? { caption: name.trim() }
                                      : {}),
                                  }
                                : v,
                            ),
                          },
                        });
                        close();
                      }}
                    >
                      Готово
                    </PrimaryButton>
                  </>
                ) : group.type === "categories" ? (
                  <strong>{group.items[cell].id}</strong>
                ) : (
                  !m.demo && (
                    <MenuRow
                      title="Изменить в каталоге"
                      description="Изменения затронут все приложения бизнеса"
                      icon={<PenLine />}
                      onClick={() => edit(group.items[cell].id)}
                    />
                  )
                )}
                <button
                  className="ta-remove"
                  onClick={() => {
                    patchBlock({
                      group: {
                        ...group,
                        items: group.items.filter((_, i) => i !== cell),
                      },
                    });
                    close();
                  }}
                >
                  <Trash2 size={17} /> Убрать из подборки
                </button>
              </>
            )}
            {panel === "Изменить блок" && blocks[index] && (
              <>
                {field("Подпись", name, input, 160)}
                <PrimaryButton
                  disabled={!name.trim()}
                  onClick={() => {
                    patchBlock({ text: name.trim() });
                    close();
                  }}
                >
                  Готово
                </PrimaryButton>
                <button
                  className="ta-remove"
                  onClick={() => {
                    changePage({
                      blocks: blocks.filter((_, i) => i !== index),
                    });
                    close();
                  }}
                >
                  Убрать с витрины
                </button>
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
                {d.pages.length < 12 &&
                  !d.pages.some((p) => p.title === "Обзор") && (
                    <MenuRow
                      icon={<Layers />}
                      title="Добавить «Обзор»"
                      description="Слайды, подборка товаров и услуги"
                      onClick={() => {
                        const row = (
                          type: "products" | "services",
                          text: string,
                        ) => {
                          const base = collection(type);
                          return {
                            ...base,
                            text,
                            group: {
                              ...base.group!,
                              items: catalog.visible
                                .filter(
                                  (p) =>
                                    (p.item_type === "service") ===
                                    (type === "services"),
                                )
                                .slice(0, 8)
                                .map((p) => ({ id: p.id })),
                            },
                          };
                        };
                        change({
                          pages: [
                            ...d.pages,
                            {
                              title: "Обзор",
                              blocks: [
                                collection("slides"),
                                row("products", "Рекомендуем"),
                                row("services", "Услуги"),
                              ],
                            },
                          ],
                        });
                        select(d.pages.length);
                        close();
                      }}
                    />
                  )}
                {field("Новая страница", name, input)}
                <PrimaryButton
                  disabled={!name.trim() || d.pages.length >= 12}
                  onClick={() => {
                    change({
                      pages: [
                        ...d.pages,
                        {
                          title: name.trim(),
                          blocks: [
                            collection("slides"),
                            collection("products"),
                          ],
                        },
                      ],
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
            {panel === "Общий каталог" && (
              <>
                <CatalogV2
                  library={library}
                  apps={() => {
                    close();
                    if (!blocksMode) m.openList();
                  }}
                  preview={m.demo}
                />
                {!blocksMode && <button className="ta-action" onClick={() => tool("Каталог")}>
                  Показ товаров в приложении
                </button>}
              </>
            )}
            {panel === "Каталог" && (
              <>
                {notice && <p role="status">{notice}</p>}
                {group && (
                  <button
                    className="ta-action"
                    onClick={() => startFill(index)}
                  >
                    Вернуться к подборке
                  </button>
                )}
                <MenuRow
                  title="Фото и видео"
                  icon={<Images />}
                  onClick={() => tool("Медиатека")}
                />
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
              <>
                <MenuRow
                  icon={<Files />}
                  title="Страницы"
                  description="Добавить страницу в меню"
                  onClick={() => tool("Страницы")}
                />
                <MenuRow
                  icon={<Store />}
                  title="Весь каталог на главной"
                  description={(d.catalog ?? x.shop) ? "Включён" : "Выключен"}
                  onClick={() => change({ catalog: !(d.catalog ?? x.shop) })}
                />
              </>
            )}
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
                <div className="ta-strip">
                  {[
                    d.pages[0].label || d.pages[0].title,
                    ...shortcuts.labels,
                  ].map((v, i) => (
                    <button
                      key={i}
                      aria-pressed={shortcut === i}
                      onClick={() => {
                        setShortcut(i);
                        setLabel(v);
                      }}
                    >
                      {v}
                    </button>
                  ))}
                </div>
                {shortcut >= 0 && (
                  <>
                    {field("Подпись", label, setLabel, 16)}
                    {(shortcut === 1 || shortcut === 2) && (
                      <label>
                        <input
                          type="checkbox"
                          checked={
                            shortcut === 1 ? shortcuts.catalog : shortcuts.cart
                          }
                          onChange={(e) =>
                            change({
                              shortcuts: {
                                ...shortcuts,
                                [shortcut === 1 ? "catalog" : "cart"]:
                                  e.target.checked,
                              },
                            })
                          }
                        />{" "}
                        В нижнем меню
                      </label>
                    )}
                    <PrimaryButton
                      disabled={!label.trim()}
                      onClick={() => {
                        if (!shortcut)
                          change({
                            pages: d.pages.map((p, i) =>
                              i ? p : { ...p, label: label.trim() },
                            ),
                          });
                        else
                          change({
                            shortcuts: {
                              ...shortcuts,
                              labels: shortcuts.labels.map((t, i) =>
                                i === shortcut - 1 ? label.trim() : t,
                              ),
                            },
                          });
                        close();
                      }}
                    >
                      Готово
                    </PrimaryButton>
                  </>
                )}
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
                    {x.dirty
                      ? "Сохраните изменения перед публикацией."
                      : "После публикации новая версия будет доступна по ссылке приложения."}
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
            {!m.demo && !previewHost && !x.legacy && panel === "Информация о приложении" && (
              <MenuRow title="Telegram-бот" icon={<Bot />} onClick={() => open("Telegram-бот")} />
            )}
            {panel === "Telegram-бот" && (
              <StorefrontTelegram key={x.id} business={context.business} appId={x.id} name={x.name} />
            )}
            {blocksMode && panel === "Информация о приложении" && (
              <MenuRow title="Ссылки, QR и установка" icon={<QrCode />} onClick={() => tool("Ссылки и QR")} />
            )}
            {panel === "Доставка" && !m.demo && (
              <DeliveryAppOverview key={x.id} business={context.business} id={x.id} lock={lockConfig} />
            )}
            {sections[panel] && panel !== "Доставка" && !m.demo && (
              <AppManagement
                key={panel}
                section={sections[panel]}
                business={context.business}
                id={x.id}
                lock={lockConfig}
                done={(name, shop) => {
                  update({ name, shop });
                  close();
                  notify("Настройки сохранены для приложения «" + name + "»");
                }}
              />
            )}
            {m.demo && panel === "Информация о приложении" && (
              <>
                {field("Название", name, input)}
                <PrimaryButton
                  disabled={!name.trim()}
                  onClick={() => {
                    update({ name: name.trim() });
                    close();
                  }}
                >
                  Сохранить в демо
                </PrimaryButton>
              </>
            )}
            {m.demo &&
              sections[panel] &&
              panel !== "Информация о приложении" && (
                <p>Настройки доступны в серверном кабинете приложения.</p>
              )}
            {panel === "Статистика витрины" && (
              <StorefrontTraffic key={x.id} business={context.business} app={x.id} />
            )}
            {link && panel === "Ссылки и QR" && !m.demo && !previewHost ? (
              <StorefrontTraffic key={x.id} mode="links" business={context.business} app={x.id}
                name={x.name} url={x.live ? link : undefined} />
            ) : link && panel === "Ссылки и QR" ? (
              <Card>
                {x.live ? (
                  <div
                    style={{ textAlign: "center", overflowWrap: "anywhere" }}
                  >
                    <QRCodeSVG value={link} marginSize={4} size={200} />
                    <p>
                      <a href={link} target="_blank" rel="noopener">
                        {link}
                      </a>
                    </p>
                    <button onClick={() => navigator.clipboard.writeText(link)}>
                      Скопировать ссылку
                    </button>
                  </div>
                ) : (
                  <p>Сначала опубликуйте приложение.</p>
                )}
              </Card>
            ) : (
              pending[panel] && (
                <Card>
                  <strong>Ожидает подключения</strong>
                  <p>{pending[panel]}</p>
                </Card>
              )
            )}
          </div>
        </Sheet>
      )}
    </section>
  );
}
