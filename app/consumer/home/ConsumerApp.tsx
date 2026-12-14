"use client";
import { consumerTelegram, consumerGoogleLink } from "@/lib/consumerProviders";
import { BalanceLink } from "./BalanceLink";
import { consumerAction } from "@/lib/consumerAction";
import { useEffect, useState, useRef, type ReactNode } from "react";
import dynamic from "next/dynamic";
import {
  Home,
  Store,
  MessageCircle,
  LayoutGrid,
  UserRound,
  MapPin,
  Bell,
  Search,
  Gift,
  ChevronRight,
  ChevronDown,
  ArrowUp,
  ArrowDown,
  Heart,
  Receipt,
  CalendarDays,
  SlidersHorizontal,
  ShieldCheck,
  KeyRound,
  Car,
  Users,
  Target,
  ArrowLeftRight,
  Sparkles,
  Tags,
  Briefcase,
  ShoppingBag,
  Settings,
  Download,
  LogOut,
  Check,
  type LucideIcon,
} from "lucide-react";
import { Navigation, useScreenPosition } from "@/components/ui/Navigation";
import { Sheet } from "@/components/ui/Sheet";
import { Loading } from "@/components/ui/Loading";
import { TelegramAuthButton } from "@/components/TelegramAuthButton";
import { flushSync } from "react-dom";
import { TiyinLogo } from "@/components/ui/TiyinLogo";
import { MenuRow } from "@/components/business-ui";
import { feedback, useTelegramBack } from "@/components/ui/interaction";
import { getSupabaseClient } from "@/lib/supabaseClient";
import { formatKZT, formatDate } from "@/lib/format";
import {
  services,
  widgets,
  type Widget,
  type Consumer,
  type Company,
  type Purchase,
  type Item,
} from "@/lib/consumer";
const Connect = dynamic(
  () => import("@/app/design-system/connect-preview/ConnectWorkspace"),
  { ssr: false, loading: () => <p role="status">Загружаем диалог…</p> },
);
const tabs = [
  { id: "home", label: "Главная", icon: <Home /> },
  { id: "shops", label: "Компании", icon: <Store /> },
  { id: "chat", label: "Чат", icon: <MessageCircle /> },
  { id: "services", label: "Сервисы", icon: <LayoutGrid /> },
  { id: "profile", label: "Профиль", icon: <UserRound /> },
] as const;
type Tab = (typeof tabs)[number]["id"];
const panels = {
  active: "Активные заказы и записи",
  city: "Ваш город",
  bonus: "Бонусы компаний",
  orders: "Мои заказы",
  bookings: "Мои записи",
  history: "История покупок",
  notifications: "Уведомления",
  preferences: "Настройки",
  widgets: "Главный экран",
  privacy: "Конфиденциальность",
  account: "TIYIN ID",
  install: "Установить TIYIN",
  conversation: "Диалог",
  detail: "Компания",
};
type Panel = keyof typeof panels;
const icons: Record<string, LucideIcon> = {
  earn: Briefcase,
  reward: Gift,
  power: Users,
  swap: ArrowLeftRight,
  mission: Target,
  price: Tags,
  taxi: Car,
  ai: Sparkles,
  garage: Car,
  receipts: Receipt,
  family: Users,
};
const login = "/auth?mode=client&from=consumer&tab=";
const defaults = {
  city: "",
  favorites: [] as string[],
  recent: [] as string[],
  layout: Object.keys(widgets) as Widget[],
  hidden: [] as Widget[],
  alerts: true,
  remember: true,
};
type Prefs = typeof defaults;
function read(key: string): Prefs {
  try {
    const p = JSON.parse(localStorage.getItem(key) || "{}");
    const ids = (v: unknown) =>
      Array.isArray(v) ? v.filter((x) => typeof x === "string") : [];
    const layout = [...new Set([...ids(p.layout), ...defaults.layout])].filter(
      (x) => Object.hasOwn(widgets, x),
    ) as Widget[];
    return {
      city: typeof p.city === "string" ? p.city : "",
      favorites: ids(p.favorites),
      recent: ids(p.recent),
      layout,
      hidden: ids(p.hidden).filter((x) =>
        layout.includes(x as Widget),
      ) as Widget[],
      alerts: p.alerts !== false,
      remember: p.remember !== false,
    };
  } catch {
    return defaults;
  }
}
type Install = Event & { prompt: () => Promise<void> };
export default function ConsumerApp() {
  const [session, setSession] = useState<{ id: string; token: string }>();
  useEffect(() => {
    const restore = (event: PageTransitionEvent) => {
      if (event.persisted) window.location.reload();
    };
    window.addEventListener("pageshow", restore);
    const { data } = getSupabaseClient().auth.onAuthStateChange((_, s) =>
      setSession({ id: s?.user.id ?? "guest", token: s?.access_token ?? "" }),
    );
    if ("serviceWorker" in navigator)
      void navigator.serviceWorker
        .register("/consumer/sw.js", { scope: "/consumer/" })
        .catch(() => {});
    return () => {
      window.removeEventListener("pageshow", restore);
      data.subscription.unsubscribe();
    };
  }, []);
  return session ? (
    <Space key={session.id} {...session} />
  ) : (
    <Loading label="Открываем TIYIN…" />
  );
}
function Space({ id, token }: { id: string; token: string }) {
  const key = "tiyin:consumer:v1:" + id;
  const [p, setP] = useState(() => read(key));
  const revision = useRef(0);
  const queue = useRef(Promise.resolve());
  const pendingWrites = useRef(0);
  const [syncError, report] = useState("");
  const [seen, mark] = useState<Record<string, string>>(() => {
    try {
      return JSON.parse(localStorage.getItem(key + ":statuses") || "{}") || {};
    } catch {
      return {};
    }
  });
  const [data, setData] = useState<Consumer>();
  const [error, setError] = useState("");
  const [reload, refresh] = useState(0);
  const [tab, setTab] = useState<Tab>(() => {
    try {
      return (
        tabs.find((t) => t.id === sessionStorage.getItem(key + ":tab"))?.id ||
        "home"
      );
    } catch {
      return "home";
    }
  });
  const [panel, show] = useState<Panel>();
  const [shop, select] = useState<Company>();
  const [query, search] = useState("");
  const [group, filter] = useState("Все");
  const [category, choose] = useState("");
  const [sub, chooseSub] = useState("");
  const [standalone, setStandalone] = useState(false);
  const [install, setInstall] = useState<Install>();
  const [message, notice] = useState("");
  const [busy, setBusy] = useState(false);
  const positions = useRef<Record<string, number>>({});
  const target = useScreenPosition(tab);
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => {
    setStandalone(window.matchMedia("(display-mode: standalone)").matches);
    const capture = (e: Event) => {
      e.preventDefault();
      setInstall(e as Install);
    };
    window.addEventListener("beforeinstallprompt", capture);
    return () => window.removeEventListener("beforeinstallprompt", capture);
  }, []);
  useEffect(() => {
    const ac = new AbortController();
    let pending = false;
    const load = async () => {
      if (pending || document.hidden) return;
      pending = true;
      try {
        const res = await fetch("/api/consumer", {
          headers: token ? { Authorization: "Bearer " + token } : {},
          signal: ac.signal,
          cache: "no-store",
        });
        if (!res.ok) throw Error();
        const next: Consumer = await res.json();
        if ((next.account?.id ?? "guest") !== id) throw Error();
        if (!ac.signal.aborted) {
          if (
            next.sync &&
            !pendingWrites.current &&
            next.sync.rev >= revision.current
          ) {
            revision.current = next.sync.rev;
            const remote = next.sync.prefs as Omit<Prefs, "recent">;
            setP((prev) => ({
              ...remote,
              recent: remote.remember ? prev.recent : [],
            }));
          }
          setData(next);
          setError("");
          select((old) => next.companies.find((c) => c.id === old?.id));
        }
      } catch {
        if (!ac.signal.aborted) {
          setData(undefined);
          show(undefined);
          setError("Не удалось обновить данные");
        }
      } finally {
        pending = false;
      }
    };
    void load();
    const timer = token ? window.setInterval(load, 60000) : undefined;
    document.addEventListener("visibilitychange", load);
    return () => {
      ac.abort();
      clearInterval(timer);
      document.removeEventListener("visibilitychange", load);
    };
  }, [token, id, reload]);
  function save(patch: Partial<Prefs>) {
    const next = { ...p, ...patch };
    setP(next);
    if (
      token &&
      data?.sync !== undefined &&
      Object.keys(patch).some((k) => k !== "recent")
    ) {
      pendingWrites.current++;
      queue.current = queue.current
        .then(async () => {
          const result = await consumerAction(token, {
            op: "save",
            rev: revision.current,
            prefs: { ...next, recent: undefined },
          });
          revision.current = result.rev;
          report("");
        })
        .catch((err) => {
          report(
            err.message === "409"
              ? "Настройки изменены на другом устройстве. Проверьте их снова."
              : "Настройки не синхронизированы. Повторите изменение.",
          );
          refresh((v) => v + 1);
        })
        .finally(() => {
          pendingWrites.current--;
        });
    }
    try {
      localStorage.setItem(key, JSON.stringify(next));
    } catch {
      notice("Настройки доступны до закрытия страницы");
    }
  }
  function close() {
    if (panel === "conversation") refresh((v) => v + 1);
    show(undefined);
    notice("");
  }
  function go(next: Tab) {
    close();
    try {
      sessionStorage.setItem(key + ":tab", next);
    } catch {}
    positions.current[tab] = scrollY;
    if (tab === next) window.scrollTo({ top: 0, behavior: "instant" });
    else {
      target.current = positions.current[next] ?? 0;
      setTab(next);
    }
  }
  function companies(name = "Все") {
    search("");
    filter(name);
    choose("");
    chooseSub("");
    positions.current.shops = 0;
    go("shops");
  }
  useTelegramBack(!panel && tab !== "home" ? () => go("home") : undefined);
  if (!data)
    return error ? (
      <main className="ui-empty">
        <p role="alert">{error}</p>
        <button
          className="ui-primary px-5"
          onClick={() => refresh((v) => v + 1)}
        >
          Повторить
        </button>
        <a href={login + "login"}>Войти</a>
      </main>
    ) : (
      <Loading label="Загружаем компании…" />
    );
  const { account, orders, balances, chats, items } = data;
  const byId = new Map(data.companies.map((c) => [c.id, c]));
  const known = (ids: string[]) =>
    ids.map((i) => byId.get(i)).filter((x): x is Company => !!x);
  const publicShops = data.companies.filter((c) => c.listed);
  const cities = [
    ...new Set(publicShops.map((c) => c.city).filter(Boolean)),
  ] as string[];
  const here = (c: Company) => !p.city || c.city === p.city;
  const source =
    group === "Мои"
      ? data.companies.filter((c) => c.mine)
      : group === "Избранное"
        ? known(p.favorites)
        : group === "Недавние"
          ? known(p.recent)
          : publicShops;
  const available = source.filter(here);
  const categories = [
    ...new Set(available.map((c) => c.category).filter(Boolean)),
  ] as string[];
  const scoped = available.filter((c) => !category || c.category === category);
  const inScope = new Set(scoped.map((c) => c.id));
  const products = items.filter((i) => inScope.has(i.business_id));
  const subs = [
    ...new Set(products.map((i) => i.category).filter(Boolean)),
  ] as string[];
  const q = query.trim().toLocaleLowerCase();
  const matches = products.filter(
    (i) =>
      (!sub || i.category === sub) &&
      [i.name, i.category, i.item_type === "service" ? "услуга" : "товар"]
        .join(" ")
        .toLocaleLowerCase()
        .includes(q),
  );
  const shops = scoped.filter((c) =>
    sub
      ? matches.some((i) => i.business_id === c.id)
      : [c.name, c.category, c.slug].join(" ").toLocaleLowerCase().includes(q),
  );
  const active = orders.filter(
    (o) => !["done", "cancelled", "canceled"].includes(o.status),
  );
  const activeServices = services.filter(
    (s) =>
      s.status === "active" &&
      s.permissions.every((v) => v === "consumer" && account),
  );
  const updates = orders.filter((o) => seen[o.id] !== o.status);
  function markSeen() {
    const current = Object.fromEntries(orders.map((o) => [o.id, o.status]));
    mark(current);
    try {
      localStorage.setItem(key + ":statuses", JSON.stringify(current));
    } catch {}
  }
  const unread = chats.reduce((n, c) => n + c.unread, 0);
  const favorite = (c: Company) => p.favorites.includes(c.id);
  function toggle(c: Company) {
    feedback("light");
    save({
      favorites: favorite(c)
        ? p.favorites.filter((v) => v !== c.id)
        : [c.id, ...p.favorites],
    });
  }
  function visit(c: Company) {
    if (p.remember)
      save({
        recent: [c.id, ...p.recent.filter((v) => v !== c.id)].slice(0, 12),
      });
  }
  function detail(c: Company, mode: Panel = "detail") {
    select(c);
    show(mode);
  }
  const link = (c: Company) => "/" + encodeURIComponent(c.slug);
  const avatar = (c: Company) => (
    <span className="ca-avatar">
      {c.logo_url ? (
        <img alt="" src={c.logo_url} referrerPolicy="no-referrer" />
      ) : (
        c.name.slice(0, 1)
      )}
    </span>
  );
  const star = (c: Company) => (
    <button
      className="ca-star"
      aria-label={"Избранное · " + c.name}
      aria-pressed={favorite(c)}
      onClick={() => toggle(c)}
    >
      <Heart fill={favorite(c) ? "currentColor" : "none"} />
    </button>
  );
  function row(c: Company) {
    return (
      <div className="ca-row" key={c.id}>
        <button onClick={() => detail(c)}>
          {avatar(c)}
          <span>
            <strong>{c.name}</strong>
            <small>{[c.category, c.city].filter(Boolean).join(" · ")}</small>
          </span>
        </button>
        {star(c)}
      </div>
    );
  }
  function item(i: Item) {
    const c = byId.get(i.business_id)!;
    return (
      <a
        key={i.id}
        className="ca-row"
        href={link(c) + "?product=" + encodeURIComponent(i.id)}
        onClick={() => visit(c)}
      >
        {avatar(c)}
        <span>
          <strong>{i.name}</strong>
          <small>{c.name}</small>
        </span>
        <div className="ca-price">
          {formatKZT(i.price)}
          {Number(i.old_price) > i.price && (
            <small>
              <s>{formatKZT(Number(i.old_price))}</s>
            </small>
          )}
        </div>
      </a>
    );
  }
  function order(o: Purchase) {
    const c = byId.get(o.business_id)!;
    const status: Record<string, string> = {
      new: "Новый",
      in_progress: "В работе",
      done: "Завершён",
      cancelled: "Отменён",
      canceled: "Отменён",
      accepted: "Принят",
      ready: "Готов",
      delivering: "В пути",
    };
    return (
      <a
        className="ca-row"
        key={o.id}
        href={
          "/track/" +
          encodeURIComponent(o.id) +
          "?shop=" +
          encodeURIComponent(c.slug)
        }
      >
        {avatar(c)}
        <span>
          <strong>{c.name}</strong>
          <small>
            {o.delivery_method === "Запись на услугу" ? "Запись · " : ""}
            {o.order_code} · {formatDate(o.created_at)}
          </small>
        </span>
        <div className="ca-price">
          {formatKZT(o.total_price)}
          <small>{status[o.status] || o.status}</small>
        </div>
      </a>
    );
  }
  const byCompany = (c: Company) =>
    balances.filter((b) => b.business_id === c.id);
  const auth = (
    <div className="ca-auth ui-panel">
      <h2>TIYIN ID</h2>
      <p>Один аккаунт для покупок, бонусов и диалогов.</p>
      <a className="ui-primary" href={login + "login"}>
        Войти
      </a>
      <a href={login + "register"}>Создать аккаунт</a>
    </div>
  );
  const empty = (text: string) => (
    <div className="ui-empty ui-panel">{text}</div>
  );
  function section(title: string, body: ReactNode, action?: () => void) {
    return (
      <section>
        <div className="ca-label">
          <h2>{title}</h2>
          {action && (
            <button onClick={action}>
              Все <ChevronRight size={15} />
            </button>
          )}
        </div>
        <div className="ui-panel ca-group">{body}</div>
      </section>
    );
  }
  const shortcuts = [
    ["Избранное", Heart, () => companies("Избранное")],
    ["Заказы", ShoppingBag, () => show("orders")],
    ["Записи", CalendarDays, () => show("bookings")],
    ["Сервисы", LayoutGrid, () => go("services")],
  ] as const;
  function widget(w: Widget) {
    const list =
      w === "popular"
        ? known(data!.popular).filter(here)
        : known(w === "favorites" ? p.favorites : p.recent);
    switch (w) {
      case "bonus":
        return (
          <button className="ui-panel ca-bonus" onClick={() => show("bonus")}>
            <span className="ca-gift">
              <Gift />
            </span>
            <span>
              <strong>Мои бонусы</strong>
              <small>
                {balances.length
                  ? "По компаниям · " + balances.length
                  : account
                    ? "Нет привязанных балансов"
                    : "Войдите с TIYIN ID"}
              </small>
            </span>
            <ChevronRight />
          </button>
        );
      case "active":
        return (
          !!active.length &&
          section("Сейчас", active.slice(0, 2).map(order), () => show("active"))
        );
      case "services":
        return (
          <div className="workspace-actions">
            {shortcuts.map(([label, Icon, fn]) => (
              <button key={label} onClick={fn}>
                <Icon />
                {label}
              </button>
            ))}
          </div>
        );
      case "offers": {
        const offers = items.filter(
          (i) =>
            Number(i.old_price) > i.price && here(byId.get(i.business_id)!),
        );
        return (
          !!offers.length &&
          section("Предложения", offers.slice(0, 4).map(item))
        );
      }
      default:
        return (
          !!list.length &&
          section(widgets[w], list.slice(0, 3).map(row), () =>
            companies(
              w === "popular"
                ? "Все"
                : w === "favorites"
                  ? "Избранное"
                  : "Недавние",
            ),
          )
        );
    }
  }
  const filterBar = (
    values: string[],
    value: string,
    onPick: (s: string) => void,
  ) => (
    <div className="ca-scroll no-scrollbar">
      {values.map((v) => (
        <button key={v} aria-pressed={v === value} onClick={() => onPick(v)}>
          {v}
        </button>
      ))}
    </div>
  );
  const city = (
    <button className="ca-city" onClick={() => show("city")}>
      <MapPin size={16} />
      {p.city || "Все города"}
      <ChevronDown size={14} />
    </button>
  );
  const chatRows = chats.map((t) => {
    const c = byId.get(t.business_id)!;
    return (
      <div className="ca-row" key={c.id}>
        <button onClick={() => detail(c, "conversation")}>
          {avatar(c)}
          <span>
            <strong>{c.name}</strong>
            <small>{t.snippet || "Вложение"}</small>
          </span>
        </button>
        <div className="ca-price">
          <small>{formatDate(t.updated_at)}</small>
          {t.unread > 0 && <b className="ui-count">{t.unread}</b>}
        </div>
      </div>
    );
  });
  const settings = (
    title: string,
    icon: ReactNode,
    onClick: () => void,
    description?: string,
  ) => <MenuRow {...{ icon, title, onClick, description }} />;
  const booking = (o: Purchase) => o.delivery_method === "Запись на услугу";
  const history =
    panel === "active"
      ? active
      : orders.filter((o) =>
          panel === "bookings"
            ? booking(o)
            : panel === "history"
              ? o.status === "done"
              : !booking(o),
        );
  function move(w: Widget, step: number) {
    const layout = [...p.layout],
      i = layout.indexOf(w);
    layout.splice(i, 1);
    layout.splice(i + step, 0, w);
    save({ layout });
  }
  async function signOut() {
    setBusy(true);
    try {
      const { error } = await getSupabaseClient().auth.signOut({
        scope: "local",
      });
      if (error) throw error;
      location.replace("/consumer/home");
    } catch {
      notice("Не удалось выйти. Повторите попытку.");
    } finally {
      setBusy(false);
    }
  }
  async function google() {
    setBusy(true);
    try {
      const { error } = await getSupabaseClient().auth.linkIdentity({
        provider: "google",
        options: {
          redirectTo:
            location.origin + "/auth/callback?role=client&from=consumer",
        },
      });
      if (error) throw error;
    } catch {
      notice("Связывание Google недоступно. Текущий вход сохранён.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="tiyin-business ca-root">
      <main>
        <header>
          <TiyinLogo variant="icon" size="md" />
          {city}
          <button
            aria-label="Уведомления"
            className="ca-bell"
            onClick={() => show("notifications")}
          >
            <Bell />
            {p.alerts && (unread > 0 || updates.length > 0) && <i />}
          </button>
        </header>
        {syncError && <p role="alert">{syncError}</p>}
        <div className="ui-screen ca-stack" key={tab}>
          {tab === "home" ? (
            <>
              <h1>
                {account
                  ? "Здравствуйте, " + account.name.split(" ")[0]
                  : "Добро пожаловать"}
              </h1>
              <button
                className="ca-query"
                onClick={() => {
                  flushSync(() => companies());
                  field.current?.focus({ preventScroll: true });
                }}
              >
                <Search />
                Товары, услуги и компании
              </button>
              {p.layout
                .filter((w) => !p.hidden.includes(w))
                .map((w) => (
                  <div className="ca-widget" key={w}>
                    {widget(w)}
                  </div>
                ))}
              {!publicShops.length && empty("Опубликованных компаний пока нет")}
              <button className="ca-link" onClick={() => show("widgets")}>
                <SlidersHorizontal size={17} />
                Настроить главную
              </button>
            </>
          ) : (
            <h1>{tabs.find((t) => t.id === tab)?.label}</h1>
          )}
          {tab === "shops" && (
            <>
              <div className="ca-query">
                <Search />
                <input
                  type="search"
                  ref={field}
                  value={query}
                  aria-label="Поиск"
                  placeholder="Товар, услуга или компания"
                  onChange={(e) => search(e.target.value)}
                />
              </div>
              {filterBar(
                ["Все", "Мои", "Избранное", "Недавние"],
                group,
                (v) => {
                  filter(v);
                  choose("");
                  chooseSub("");
                },
              )}
              {!!categories.length &&
                filterBar(
                  ["Все категории", ...categories],
                  category || "Все категории",
                  (v) => {
                    choose(v === "Все категории" ? "" : v);
                    chooseSub("");
                  },
                )}
              {category &&
                !!subs.length &&
                filterBar(["Все разделы", ...subs], sub || "Все разделы", (v) =>
                  chooseSub(v === "Все разделы" ? "" : v),
                )}
              {group === "Мои" && !account ? (
                auth
              ) : (
                <>
                  {shops.length > 0 && (
                    <div className="ca-group ui-panel">{shops.map(row)}</div>
                  )}
                  {!!(q || category) &&
                    !!matches.length &&
                    section("Товары и услуги", matches.map(item))}
                  {!shops.length &&
                    !matches.length &&
                    empty("Ничего не найдено. Измените город или фильтры.")}
                </>
              )}
            </>
          )}
          {tab === "chat" &&
            (!account ? (
              auth
            ) : (
              <>
                {chats.length ? (
                  <div className="ui-panel ca-group">{chatRows}</div>
                ) : (
                  empty("Откройте компанию, чтобы начать диалог.")
                )}
                <button className="ca-link" onClick={() => companies()}>
                  Найти компанию
                </button>
              </>
            ))}
          {tab === "services" && (
            <>
              <div className="tb-card tb-menu">
                {settings("Каталог компаний", <Store />, () =>
                  companies("Все"),
                )}
                {settings("Избранное", <Heart />, () => companies("Избранное"))}
                {settings("Диалоги", <MessageCircle />, () => go("chat"))}
              </div>
              <div className="tb-card tb-menu">
                {settings("Заказы", <ShoppingBag />, () => show("orders"))}
                {settings("Записи", <CalendarDays />, () => show("bookings"))}
                {settings("Бонусы компаний", <Gift />, () => show("bonus"))}
                {settings("Уведомления", <Bell />, () => show("notifications"))}
              </div>
              {[...new Set(activeServices.map((s) => s.category))].map(
                (cat) => (
                  <section key={cat}>
                    <h2>{cat}</h2>
                    <div className="ca-services">
                      {activeServices
                        .filter((s) => s.category === cat)
                        .map((s) => {
                          const Icon = icons[s.icon] || LayoutGrid;
                          const content = (
                            <>
                              <Icon />
                              <strong>{s.name}</strong>
                              <small>{s.description}</small>
                            </>
                          );
                          return (
                            <a href={s.route} key={s.name}>
                              {content}
                            </a>
                          );
                        })}
                    </div>
                  </section>
                ),
              )}
            </>
          )}
          {tab === "profile" && (
            <>
              {account ? (
                <button
                  className="ca-person ui-panel"
                  onClick={() => show("account")}
                >
                  <span>{account.name.slice(0, 1)}</span>
                  <span>
                    <strong>{account.name}</strong>
                    <small>TIYIN ID · Способы входа</small>
                  </span>
                  <ChevronRight />
                </button>
              ) : (
                auth
              )}
              <div className="tb-card tb-menu">
                {settings("История покупок", <Receipt />, () =>
                  show("history"),
                )}
                {settings("Заказы", <ShoppingBag />, () => show("orders"))}
                {settings("Записи", <CalendarDays />, () => show("bookings"))}
                {settings("Бонусы компаний", <Gift />, () => show("bonus"))}
                {settings("Избранное", <Heart />, () => companies("Избранное"))}
              </div>
              <div className="tb-card tb-menu">
                {settings("Личные настройки", <Settings />, () =>
                  show("preferences"),
                )}
                {settings("Главный экран", <SlidersHorizontal />, () =>
                  show("widgets"),
                )}
                {settings("Конфиденциальность", <ShieldCheck />, () =>
                  show("privacy"),
                )}
                {!standalone &&
                  settings("Установить TIYIN", <Download />, () =>
                    show("install"),
                  )}
              </div>
            </>
          )}
        </div>
      </main>
      <Navigation
        label="TIYIN"
        current={tab}
        onSelect={go}
        items={tabs.map((t) => ({
          ...t,
          badge: t.id === "chat" && p.alerts ? unread : 0,
        }))}
      />
      {panel && (
        <Sheet title={panels[panel]} close={close} busy={busy}>
          <h2 className="ui-sheet-title">{panels[panel]}</h2>
          <div className="overflow-y-auto ca-body">
            {panel === "city" &&
              ["", ...cities].map((v) => (
                <button
                  className="ca-option"
                  key={v}
                  onClick={() => {
                    save({ city: v });
                    choose("");
                    chooseSub("");
                    close();
                  }}
                >
                  {v || "Все города"}
                  {v === p.city && <Check />}
                </button>
              ))}
            {panel === "detail" && shop && (
              <>
                <div className="ca-row">
                  {avatar(shop)}
                  <span>
                    <strong>{shop.name}</strong>
                    <small>
                      {shop.city} · {shop.category}
                    </small>
                  </span>
                  {star(shop)}
                </div>
                {byCompany(shop).map((b, i) => (
                  <strong key={i}>{b.amount.toLocaleString("ru")} Б</strong>
                ))}
                {account &&
                  (data.linked?.includes(shop.id) ||
                    (data.verified &&
                      shop.listed &&
                      !byCompany(shop).length)) && (
                    <BalanceLink
                      key={shop.id}
                      token={token}
                      shop={shop.id}
                      linked={!!data.linked?.includes(shop.id)}
                      reload={() => refresh((v) => v + 1)}
                    />
                  )}
                {orders.filter((o) => o.business_id === shop.id).map(order)}
                <a
                  className="ui-primary"
                  href={link(shop)}
                  onClick={() => visit(shop)}
                >
                  Открыть витрину
                </a>
                {account ? (
                  <button
                    className="ca-link"
                    onClick={() => show("conversation")}
                  >
                    Написать компании
                  </button>
                ) : (
                  <a href={login + "login"}>Войти для переписки</a>
                )}
              </>
            )}
            {panel === "conversation" && shop && account && (
              <>
                <a
                  className="ca-link"
                  href={link(shop)}
                  onClick={() => visit(shop)}
                >
                  {shop.name} · Витрина <ChevronRight size={16} />
                </a>
                <Connect
                  live={{
                    mode: "buyer",
                    businessId: shop.id,
                    slug: shop.slug,
                    accessToken: token,
                  }}
                />
              </>
            )}
            {panel === "bonus" &&
              (!account
                ? auth
                : balances.length
                  ? balances.map((b, i) => {
                      const c = byId.get(b.business_id)!;
                      return (
                        <button
                          className="ca-row"
                          key={i}
                          onClick={() => detail(c)}
                        >
                          {avatar(c)}
                          <span>{c.name}</span>
                          <strong>{b.amount.toLocaleString("ru")} Б</strong>
                        </button>
                      );
                    })
                  : empty(
                      "У этого TIYIN ID пока нет привязанных бонусных профилей.",
                    ))}
            {["orders", "bookings", "history", "active"].includes(panel) &&
              (!account
                ? auth
                : history.length
                  ? history.map(order)
                  : empty("Здесь пока пусто"))}
            {panel === "notifications" && (
              <>
                {settings("Настройки уведомлений", <Bell />, () =>
                  show("preferences"),
                )}
                {!p.alerts ? (
                  empty("Индикаторы выключены")
                ) : unread || updates.length ? (
                  <>
                    {chatRows.filter((_, i) => chats[i].unread > 0)}
                    {updates.length > 0 && (
                      <>
                        <button className="ca-link" onClick={markSeen}>
                          Прочитано · Заказы и записи ({updates.length})
                        </button>
                        {updates.map(order)}
                      </>
                    )}
                  </>
                ) : (
                  empty("Новых уведомлений нет")
                )}
              </>
            )}
            {panel === "preferences" && (
              <>
                {city}
                <label>
                  Уведомления в приложении
                  <input
                    type="checkbox"
                    checked={p.alerts}
                    onChange={(e) => save({ alerts: e.target.checked })}
                  />
                </label>
                <label>
                  Запоминать посещения
                  <input
                    type="checkbox"
                    checked={p.remember}
                    onChange={(e) =>
                      save({
                        remember: e.target.checked,
                        recent: e.target.checked ? p.recent : [],
                      })
                    }
                  />
                </label>
                <p>
                  {data.sync !== undefined
                    ? "Настройки и избранное синхронизируются через TIYIN ID. Недавние витрины остаются на устройстве."
                    : "Настройки и избранное хранятся в этом браузере."}{" "}
                  Индикаторы работают внутри приложения.
                </p>
              </>
            )}
            {panel === "widgets" && (
              <>
                <p>Пустые разделы появляются, когда в них есть данные.</p>
                {p.layout.map((w, i) => (
                  <div className="ca-edit" key={w}>
                    <label>
                      <input
                        type="checkbox"
                        checked={!p.hidden.includes(w)}
                        onChange={(e) =>
                          save({
                            hidden: e.target.checked
                              ? p.hidden.filter((h) => h !== w)
                              : [...p.hidden, w],
                          })
                        }
                      />
                      {widgets[w]}
                    </label>
                    <button
                      disabled={!i}
                      aria-label={widgets[w] + " выше"}
                      onClick={() => move(w, -1)}
                    >
                      <ArrowUp />
                    </button>
                    <button
                      disabled={i === p.layout.length - 1}
                      aria-label={widgets[w] + " ниже"}
                      onClick={() => move(w, 1)}
                    >
                      <ArrowDown />
                    </button>
                  </div>
                ))}
              </>
            )}
            {panel === "account" && account && (
              <>
                <strong>{account.name}</strong>
                <p>{account.id}</p>
                <p>
                  Способы входа ·{" "}
                  {account.providers
                    .map(
                      (provider) =>
                        ({
                          google: "Google",
                          telegram: "Telegram",
                          email: "Почта",
                        })[provider] || provider,
                    )
                    .join(", ") || "TIYIN ID"}
                </p>
                {consumerTelegram &&
                  !account.providers.includes("telegram") && (
                    <TelegramAuthButton
                      roleMode="client"
                      action="link"
                      accessToken={token}
                      onSuccess={() => {
                        notice("Telegram привязан");
                        refresh((v) => v + 1);
                      }}
                      onError={notice}
                    />
                  )}
                {consumerGoogleLink &&
                  !account.providers.includes("google") && (
                    <button
                      className="ca-link"
                      disabled={busy}
                      onClick={google}
                    >
                      <KeyRound />
                      Привязать Google
                    </button>
                  )}
                <a className="ca-link" href="/dashboard">Кабинет бизнеса</a>
                <button className="ca-link" disabled={busy} onClick={signOut}>
                  <LogOut />
                  Выйти на этом устройстве
                </button>
              </>
            )}
            {panel === "privacy" && (
              <>
                <p>
                  Компании видят только свои заказы. Гостевые покупки не
                  объединяются по номеру телефона.
                </p>
                <a className="ca-link" href="/privacy">
                  Политика конфиденциальности
                </a>
                <button
                  className="ca-link"
                  onClick={() => {
                    save({ recent: [] });
                    notice("История посещений очищена");
                  }}
                >
                  Очистить недавние витрины
                </button>
              </>
            )}
            {panel === "install" &&
              (install ? (
                <button
                  className="ui-primary"
                  onClick={() => {
                    void install.prompt();
                    setInstall(undefined);
                  }}
                >
                  Установить
                </button>
              ) : (
                <p>
                  На iPhone откройте TIYIN в Safari, нажмите «Поделиться» и
                  выберите «На экран Домой». На Android используйте «Установить
                  приложение» в меню Chrome.
                </p>
              ))}
            {message && <p role="status">{message}</p>}
          </div>
        </Sheet>
      )}
    </div>
  );
}
