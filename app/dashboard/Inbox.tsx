"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Bell, ChevronRight, ListFilter, MessageCircle, Package, WalletCards } from "lucide-react";
import ConnectWorkspace from "@/app/design-system/connect-preview/ConnectWorkspace";
import { formatKZT } from "@/lib/format";
import { getSupabaseClient } from "@/lib/supabaseClient";
import type { DeliveryRecord, Order, Product } from "@/lib/types";
import { InboxOrderDetails, InboxOverlay, type OrderSheetActions } from "./InboxOrderSheet";
import { aiSource, blankInbox, eventNames, inboxSource, payName, statusNames, timeLabel,
  type InboxAi, type InboxEvent, type InboxMetadata, type InboxSource, type InboxTab, type InboxThread } from "./inboxData";
import "./inbox.css";

const tabs: { id: InboxTab; name: string }[] = [
  { id: "all", name: "Все" }, { id: "orders", name: "Заказы" }, { id: "messages", name: "Сообщения" }, { id: "events", name: "Уведомления" },
];
const quick = [
  { id: "all", name: "Все" }, { id: "new", name: "Новые" }, { id: "in_progress", name: "В работе" },
  { id: "done", name: "Завершённые" }, { id: "archive", name: "Архив" },
] as const;
type Status = typeof quick[number]["id"];
type Entry = { key: string; at: string; source: InboxSource; unread: boolean } & (
  { kind: "orders"; order: Order } |
  { kind: "events"; order: Order; event: InboxEvent } |
  { kind: "messages"; thread: InboxThread } |
  { kind: "ai"; thread: InboxAi }
);

function SourceIcon({ source, kind }: { source: InboxSource; kind: Entry["kind"] }) {
  const [missing, setMissing] = useState<string>();
  return <span className="inbox-source-icon" data-tone={source.tone || kind} aria-hidden>
    {source.logo && source.logo !== missing ? <img src={source.logo} alt="" onError={() => setMissing(source.logo)} /> :
      kind === "events" ? <Bell size={16} /> : kind === "messages" || kind === "ai" ? <MessageCircle size={17} /> :
        source.tone === "pay" ? <WalletCards size={17} /> : !["web", "telegram", "instagram", "whatsapp"].includes(source.id) ?
          source.name[0] : <Package size={17} />}
  </span>;
}

export function Inbox({ businessId, token, orders, products, deliveries, origin, actions, error, filter, source = "all",
  initial = "all", resetFilter, openSettings, openConnect, openAi, preview, requestOrder, clearRequest }: {
  businessId: string; token: string; orders: Order[]; products: Product[]; deliveries: Record<string, DeliveryRecord>;
  origin: string; actions: Omit<OrderSheetActions, "archive">; error?: boolean; filter: "new" | "checks" | "paid" | null;
  source?: string; initial?: InboxTab; resetFilter: () => void; openSettings: () => void; openConnect: () => void;
  openAi: (id: string) => void; preview?: boolean; requestOrder?: string; clearRequest: () => void;
}) {
  const [tab, setTab] = useState<InboxTab>(filter || source !== "all" ? "orders" : initial);
  const [status, setStatus] = useState<Status>("all");
  const [payFilter, setPayFilter] = useState<"pending_review" | "paid">();
  const [scope, setScope] = useState("");
  const [onlyUnread, setOnlyUnread] = useState(false);
  const [showFilters, setShowFilters] = useState(false);
  const [limit, setLimit] = useState(24);
  const [selected, select] = useState<{ id: string; view: "order" | "payment" }>();
  const [latestDelivery, setLatestDelivery] = useState<{ id: string; value: DeliveryRecord | null }>();
  const [chat, setChat] = useState<InboxThread>();
  const [metadata, setMetadata] = useState<InboxMetadata>(blankInbox);
  const [logos, setLogos] = useState<Record<string, string>>({});
  const [threads, setThreads] = useState<InboxThread[]>([]);
  const [ai, setAi] = useState<InboxAi[]>([]);
  const [feedFailed, setFeedFailed] = useState(false);
  const [messagesFailed, setMessagesFailed] = useState(false);
  const [loading, setLoading] = useState(Boolean(token));
  const [reload, refresh] = useState(0);
  const marks = useRef<Record<string, { read?: boolean; archived?: boolean }>>({});
  const ids = useMemo(() => orders.map(order => order.id).slice(0, 1000).join(","), [orders]);

  useEffect(() => {
    setTab(initial);
  }, [initial]);

  useEffect(() => {
    if (!filter && source === "all") return;
    setTab("orders");
    setStatus("all");
    setLimit(24);
  }, [filter, source]);

  useEffect(() => {
    if (!requestOrder || !orders.some(order => order.id === requestOrder)) return;
    select({ id: requestOrder, view: "order" });
    void mark("order:" + requestOrder, "read", requestOrder);
    clearRequest();
  }, [requestOrder, orders, clearRequest]);

  useEffect(() => {
    if (!token) return;
    const controller = new AbortController();
    const headers = { Authorization: `Bearer ${token}`, "X-Tiyin-Business": businessId };
    void fetch("/api/dashboard/apps?action=list&logos=1", { signal: controller.signal, headers, cache: "no-store" })
      .then(async response => response.ok ? response.json() : [])
      .then((result: { id: string; business: string; logoUrl?: string }[]) => {
        if (!controller.signal.aborted && Array.isArray(result)) {
          setLogos(Object.fromEntries(result.flatMap(item => item.business === businessId && item.logoUrl ? [[item.id, item.logoUrl]] : [])));
        }
      }).catch(() => {});
    return () => controller.abort();
  }, [token, businessId]);

  useEffect(() => {
    if (!token) return;
    const controller = new AbortController();
    let pending = false;
    const headers = { Authorization: `Bearer ${token}`, "X-Tiyin-Business": businessId };
    async function json(path: string, body?: object) {
      const response = await fetch(path, { signal: controller.signal, cache: "no-store",
        headers: { ...headers, ...(body ? { "Content-Type": "application/json" } : {}) },
        ...(body ? { method: "POST", body: JSON.stringify(body) } : {}),
      });
      if (!response.ok) throw Error();
      return response.json();
    }
    async function load() {
      if (pending || document.visibilityState === "hidden") return;
      pending = true;
      const results = await Promise.allSettled([
        json("/api/dashboard/inbox", { action: "feed", orders: ids ? ids.split(",") : [] }),
        json("/api/connect?" + new URLSearchParams({ mode: "business", businessId })),
        json("/api/dashboard/ai-center"),
      ]);
      pending = false;
      if (controller.signal.aborted) return;
      const [feed, dialogs, aiResult] = results;
      if (feed.status === "fulfilled") {
        const value: InboxMetadata = feed.value;
        for (const key of Object.keys(marks.current)) {
          const pending = marks.current[key];
          const remote = value.marks[key];
          if (remote && (pending.read === undefined || pending.read === remote.read)
            && (pending.archived === undefined || pending.archived === remote.archived)) delete marks.current[key];
        }
        setMetadata(value);
      }
      if (dialogs.status === "fulfilled") setThreads(dialogs.value.threads ?? []);
      if (aiResult.status === "fulfilled") setAi(aiResult.value.conversations ?? []);
      setFeedFailed(feed.status === "rejected");
      setMessagesFailed(dialogs.status === "rejected" || aiResult.status === "rejected");
      setLoading(false);
    }
    void load();
    const timer = window.setInterval(() => void load(), 12000);
    const visibility = () => { if (document.visibilityState === "visible") void load(); };
    document.addEventListener("visibilitychange", visibility);
    return () => {
      controller.abort();
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", visibility);
    };
  }, [businessId, ids, reload, token]);

  useEffect(() => {
    if (!metadata.telegramMilestones || !token || token.startsWith("fixture-")) return;
    const supabase = getSupabaseClient();
    let disposed = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const channel = supabase.channel("connect:" + businessId + ":feed", { config: { private: true } })
      .on("broadcast", { event: "changed" }, () => {
        if (timer || document.visibilityState === "hidden") return;
        timer = setTimeout(() => { timer = undefined; refresh(value => value + 1); }, 700);
      });
    void supabase.realtime.setAuth(token).then(() => { if (!disposed) channel.subscribe(); }).catch(() => {});
    return () => { disposed = true; clearTimeout(timer); void supabase.removeChannel(channel); };
  }, [businessId, token, metadata.telegramMilestones]);

  const openedId = selected?.id;
  useEffect(() => {
    if (!openedId || !token) return;
    const controller = new AbortController();
    let sequence = 0;
    const load = async () => {
      const request = ++sequence;
      const { data, error } = await getSupabaseClient().from("deliveries").select("*")
        .eq("business_id", businessId).eq("order_id", openedId).order("created_at", { ascending: false })
        .limit(12).abortSignal(controller.signal);
      if (!error && !controller.signal.aborted && request === sequence) {
        const list = (data ?? []) as DeliveryRecord[];
        setLatestDelivery({ id: openedId, value: list.find(delivery => !["cancelled", "failed"].includes(delivery.status)) ?? list[0] ?? null });
      }
    };
    void load();
    const timer = window.setInterval(() => { if (document.visibilityState === "visible") void load(); }, 12000);
    return () => { controller.abort(); window.clearInterval(timer); };
  }, [businessId, openedId, token]);

  const origins = new Map(metadata.origins.map(value => [value.id, value]));
  const orderMap = new Map(orders.map(order => [order.id, order]));
  const read = (key: string) => marks.current[key]?.read ?? metadata.marks[key]?.read;
  const archived = (id: string) => marks.current["order:" + id]?.archived ?? metadata.marks["order:" + id]?.archived ?? false;
  const entries: Entry[] = [
    ...orders.map((order): Entry => ({
      key: "order:" + order.id, kind: "orders", order, at: order.created_at, source: inboxSource(order, origins, logos),
      unread: !read("order:" + order.id) && order.status === "new",
    })),
    ...metadata.events.flatMap((event): Entry[] => {
      const order = orderMap.get(event.order_id);
      return order && eventNames[event.kind] ? [{ key: event.key, kind: "events", order, event, at: event.at,
        source: inboxSource(order, origins, logos), unread: !read(event.key) }] : [];
    }),
    ...threads.filter(thread => !thread.archived).map((thread): Entry => ({
      key: "thread:" + thread.id, kind: "messages", thread, at: thread.updatedAt,
      source: thread.channel === "telegram" ? { id: "telegram", name: "Telegram", tone: "message" } :
        { id: thread.scope === "support" ? "support" : "connect", name: thread.scope === "support" ? "Поддержка TIYIN" : "TIYIN Connect", tone: "message" },
      unread: thread.unread > 0,
    })),
    ...ai.filter(thread => Boolean(thread.last_message_at)).map((thread): Entry => ({
      key: "ai:" + thread.id, kind: "ai", thread, at: thread.last_message_at, source: aiSource(thread.channel), unread: false,
    })),
  ];
  const sources = [...new Map(entries.map(entry => [entry.source.id, entry.source])).values()]
    .sort((a, b) => a.name.localeCompare(b.name, "ru"));
  const visible = entries.filter(entry => {
    if (tab !== "all" && entry.kind !== tab && !(tab === "messages" && entry.kind === "ai")) return false;
    if (scope && entry.source.id !== scope) return false;
    if (onlyUnread && !entry.unread) return false;
    if (entry.kind !== "orders") return true;
    if (payFilter && entry.order.payment_status !== payFilter) return false;
    if (source !== "all" && (entry.order.source || "web") !== source) return false;
    if (filter === "paid" && entry.order.payment_status !== "paid" ||
      filter === "checks" && entry.order.payment_status !== "pending_review" ||
      filter === "new" && entry.order.status !== "new") return false;
    return status === "archive" ? archived(entry.order.id) : !archived(entry.order.id) && (status === "all" || entry.order.status === status);
  }).sort((a, b) => Date.parse(b.at) - Date.parse(a.at) || a.key.localeCompare(b.key));

  async function mark(key: string, action: "read" | "archive" | "restore", orderId: string) {
    if (!token && !preview) return false;
    if (token) {
      try {
        const res = await fetch("/api/dashboard/inbox", { method: "POST", headers: {
          Authorization: `Bearer ${token}`, "X-Tiyin-Business": businessId, "Content-Type": "application/json",
        }, body: JSON.stringify({ key, action, orderId }) });
        if (!res.ok) return false;
      } catch { return false; }
    }
    const patch = action === "read" ? { read: true } : { archived: action === "archive" };
    marks.current = { ...marks.current, [key]: { ...marks.current[key], ...patch } };
    setMetadata(value => ({ ...value, marks: { ...value.marks, [key]: { ...value.marks[key], ...patch } } }));
    return true;
  }

  function open(entry: Entry, view: "order" | "payment" = "order") {
    if (entry.kind === "messages") { setChat(entry.thread); return; }
    if (entry.kind === "ai") { openAi(entry.thread.id); return; }
    select({ id: entry.order.id, view });
    if (entry.unread) void mark(entry.key, "read", entry.order.id);
    if (entry.kind === "events" && !read("order:" + entry.order.id)) void mark("order:" + entry.order.id, "read", entry.order.id);
  }

  function chooseTab(next: InboxTab) {
    if (filter || source !== "all") resetFilter();
    setTab(next);
    setPayFilter(undefined);
    setStatus("all");
    setLimit(24);
  }

  const chosen = selected ? orderMap.get(selected.id) : undefined;
  return <div className="inbox-screen">
    <div className="inbox-toolbar">
      <div className="inbox-tab-list" role="group" aria-label="Входящие">
        {tabs.map(item => <button type="button" key={item.id} aria-pressed={item.id === tab} onClick={() => chooseTab(item.id)}>{item.name}</button>)}
      </div>
      <button type="button" className="inbox-icon-button" aria-label="Фильтры" onClick={() => setShowFilters(true)}>
        <ListFilter size={19} />{(scope || onlyUnread) && <span className="inbox-dot" />}
      </button>
    </div>
    {tab === "orders" && <div className="inbox-chips" role="group" aria-label="Статус заказа">
      {quick.map(item => <button type="button" key={item.id} aria-pressed={item.id === status} onClick={() => {
        if (filter || source !== "all") resetFilter();
        setStatus(item.id); setLimit(24);
      }}>{item.name}</button>)}
    </div>}
    {(filter || source !== "all") && <div className="inbox-row inbox-soft">
      <span className="inbox-grow">{filter === "checks" ? "Чеки на проверку" : filter === "paid" ? "История оплат" : filter === "new" ? "Новые заказы" : "Счета TIYIN PAY"}</span>
      <button type="button" onClick={resetFilter}>Сбросить</button>
    </div>}
    {payFilter && <button type="button" className="inbox-active-filter" onClick={() => setPayFilter(undefined)}>
      {payFilter === "paid" ? "Оплаченные заказы" : "Чеки на проверке"} ×
    </button>}
    {scope && <button className="inbox-active-filter" type="button" onClick={() => setScope("")}>Источник · {sources.find(item => item.id === scope)?.name ?? "Не выбран"} ×</button>}
    {(error || ((tab === "all" || tab === "events") && feedFailed) || ((tab === "all" || tab === "messages") && messagesFailed)) &&
      <div className="inbox-row inbox-soft" role="alert"><span className="inbox-grow">Часть событий недоступна</span>
        <button type="button" onClick={() => refresh(value => value + 1)}>Повторить</button></div>}
    <div className="inbox-list">
      {!visible.length && <p className="inbox-empty" role="status">{loading ? "Загружаем входящие…" : "Пока ничего нет"}</p>}
      {visible.slice(0, limit).map(entry => {
        const order = entry.kind === "orders" ? entry.order : undefined;
        const title = entry.kind === "events" ? eventNames[entry.event.kind] : entry.kind === "messages" ? entry.thread.name :
          entry.kind === "ai" ? entry.thread.customer_name || entry.thread.client_name || "Диалог TIYIN AI" : "";
        const subtitle = entry.kind === "events" ? entry.order.order_code + " · " + formatKZT(entry.order.total_price) :
          entry.kind === "messages" ? entry.thread.snippet : entry.kind === "ai" ? entry.thread.summary : "";
        if (!order) return <button type="button" className="inbox-card inbox-row inbox-event" key={entry.key}
          onClick={() => open(entry, entry.kind === "events" && (entry.event.kind === "receipt" || entry.event.kind.startsWith("payment")) ? "payment" : "order")}>
          <SourceIcon source={entry.source} kind={entry.kind} />
          <span className="inbox-grow"><strong>{title}</strong><span className="inbox-source-text inbox-block">{entry.source.name}</span>
            {subtitle && <span className="inbox-muted inbox-snippet">{subtitle}</span>}</span>
          <span className="inbox-card-time">{entry.unread && <span className="inbox-dot" aria-label="Непрочитано" />}{timeLabel(entry.at)}</span>
        </button>;
        const items = Array.isArray(order.items) ? order.items : [];
        const payment = order.payment_status === "pending_review";
        return <article className="inbox-card inbox-order" key={entry.key}>
          <button type="button" className="inbox-order-hit" onClick={() => open(entry)} aria-label={`Открыть ${order.order_code}`}>
            <span className="inbox-row">
              <SourceIcon source={entry.source} kind={entry.kind} />
              <span className="inbox-grow"><strong>{entry.source.name} · {order.order_code}</strong>
                <span className="inbox-muted inbox-block">{[order.client_name, order.delivery_method].filter(Boolean).join(" · ") || "Покупатель не указан"}</span>
              </span>
              <span className="inbox-card-time">{entry.unread && <span className="inbox-dot" aria-label="Непрочитано" />}{timeLabel(entry.at)}</span>
            </span>
            {items.length > 0 && <span className="inbox-order-items inbox-block">{items[0].name}{items.length > 1 ? " + ещё " + (items.length - 1) : ""}</span>}
            <span className="inbox-between"><b className="inbox-price">{formatKZT(order.total_price)}</b>
              <span className={order.payment_status === "paid" ? "inbox-paid" : "inbox-muted"}>{payName(order)}</span></span>
          </button>
          <div className="inbox-between inbox-order-bottom">
            <span className="inbox-source-text">{statusNames[order.status]}</span>
            <button type="button" className="inbox-soft-button" onClick={() => open(entry, payment ? "payment" : "order")}>
              {payment ? "Проверить оплату" : order.status === "new" && ["paid", "unpaid"].includes(order.payment_status || "unpaid") &&
                (order.payment_status === "paid" || /налич|при получении/i.test(order.payment_method || "") || order.payment_provider === "cash") ? "Принять" : "Открыть"}
            </button>
          </div>
        </article>;
      })}
    </div>
    {visible.length > limit && <button type="button" className="inbox-soft-button" onClick={() => setLimit(value => value + 24)}>Показать ещё</button>}
    {tab === "messages" && <button type="button" className="inbox-soft-button" onClick={openConnect}>Открыть TIYIN Connect</button>}
    {tab === "events" && <button type="button" className="inbox-soft-button" onClick={openSettings}>Настройки уведомлений</button>}

    {showFilters && <InboxOverlay title="Фильтры" close={() => setShowFilters(false)}>
      <div className="inbox-menu">
        <label className="inbox-row" htmlFor="inbox-unread"><span className="inbox-grow">Только непрочитанные</span>
          <input id="inbox-unread" type="checkbox" checked={onlyUnread} onChange={event => {
            setOnlyUnread(event.target.checked); setLimit(24);
          }} /></label>
        <p className="inbox-muted">Источник события</p>
        {[{ id: "", name: "Все источники" }, ...sources].map(item => <button type="button" key={item.id}
          aria-pressed={item.id === scope} onClick={() => { setScope(item.id); setLimit(24); setShowFilters(false); }}>
          {item.name}{item.id === scope && <span aria-hidden>✓</span>}
        </button>)}
        {(["pending_review", "paid"] as const).map(payment => <button type="button" key={payment}
          onClick={() => { setShowFilters(false); chooseTab("orders"); setPayFilter(payment); }}>
          {payment === "paid" ? "Оплаченные заказы" : "Чеки на проверке"}<ChevronRight size={16} />
        </button>)}
        <button type="button" onClick={() => { setShowFilters(false); chooseTab("orders"); setStatus("archive"); }}>
          Архив заказов<ChevronRight size={16} />
        </button>
      </div>
    </InboxOverlay>}
    {chosen && selected && <InboxOrderDetails key={selected.id} order={chosen} source={inboxSource(chosen, origins, logos)}
      telegramMilestones={metadata.telegramMilestones && origins.has(chosen.id)}
      initial={selected.view} close={() => { select(undefined); setLatestDelivery(undefined); }} token={token} products={products} origin={origin}
      delivery={latestDelivery?.id === chosen.id ? latestDelivery.value : deliveries[chosen.id] || null} archived={archived(chosen.id)} events={metadata.events.filter(event => event.order_id === chosen.id)}
      actions={{ ...actions, delivery: (id, value) => { setLatestDelivery({ id, value }); actions.delivery(id, value); },
        archive: (id, value) => mark("order:" + id, value ? "archive" : "restore", id) }} demo={preview} />}
    {chat && token && <InboxOverlay title={chat.name} subtitle={chat.channel === "telegram" ? "Telegram" : chat.scope === "support" ? "Поддержка TIYIN" : "TIYIN Connect"}
      close={() => { setChat(undefined); refresh(value => value + 1); }}>
      <ConnectWorkspace inboxThread={chat.id} live={{ mode: "business", businessId, accessToken: token }} />
    </InboxOverlay>}
  </div>;
}
