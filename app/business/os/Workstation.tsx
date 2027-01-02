"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import { BarChart3, Bell, Bot, CircleUserRound, Link2, Plus, ShoppingBag, Users, WalletCards } from "lucide-react";
import { BottomSheet } from "@/components/ui/BottomSheet";
import { MenuRow } from "@/components/business-ui";
import { StorefrontTraffic } from "@/app/dashboard/StorefrontTraffic";
import { eventNames, type InboxMetadata } from "@/app/dashboard/inboxData";
import { periodStart } from "@/app/dashboard/finance";
import { formatKZT } from "@/lib/format";
import { getSupabaseClient } from "@/lib/supabaseClient";
import { MyApps, type HomeApp } from "./BusinessSummary";
import "./workstation.css";

export function WorkspaceIcon() {
  return <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth="1.8" aria-hidden="true">
    <rect x="3" y="3" width="7" height="7" rx="1.6" />
    <rect x="14" y="3" width="7" height="7" rx="1.6" />
    <rect x="3" y="14" width="7" height="7" rx="1.6" />
    <circle cx="17.5" cy="17.5" r="3.5" />
  </svg>;
}

export type WorkspacePeriod = 1 | 7 | 30;
export type WorkspaceApp = HomeApp & { published?: boolean };
type Connection = { id: string; businessId: string; name: string; botId: number; username: string; channel?: string; enabled?: boolean };
type Counter = { key: string; value: number | null };

function useCounters(business: string, token: string, period: WorkspacePeriod, orderIds: string | undefined, version: string,
  previewCounts?: { orders?: number; clients?: number }) {
  const [orders, setOrders] = useState<Counter>();
  const [clients, setClients] = useState<Counter>();
  const [events, setEvents] = useState<Counter>();
  const periodKey = business + "/" + period;
  useEffect(() => {
    if (!token || previewCounts) return;
    const cancellation = new AbortController();
    const db = getSupabaseClient();
    void Promise.resolve(db.from("orders").select("id", { head: true, count: "exact" })
      .eq("business_id", business).gte("created_at", new Date(periodStart(period, Date.now())).toISOString())
      .lte("created_at", new Date().toISOString()).abortSignal(cancellation.signal))
      .then(result => {
        if (!cancellation.signal.aborted) setOrders({ key: periodKey, value: result.error ? null : result.count });
      }, () => { if (!cancellation.signal.aborted) setOrders({ key: periodKey, value: null }); });
    return () => cancellation.abort();
  }, [business, period, periodKey, token, orderIds, previewCounts]);
  useEffect(() => {
    if (!token || previewCounts) return;
    const cancellation = new AbortController();
    const db = getSupabaseClient();
    void Promise.resolve(db.from("clients").select("id", { head: true, count: "exact" })
      .eq("business_id", business).abortSignal(cancellation.signal))
      .then(result => {
        if (!cancellation.signal.aborted) setClients({ key: business, value: result.error ? null : result.count });
      }, () => { if (!cancellation.signal.aborted) setClients({ key: business, value: null }); });
    return () => cancellation.abort();
  }, [business, token, version, previewCounts]);
  useEffect(() => {
    if (!token || previewCounts) return;
    const cancellation = new AbortController();
    if (orderIds === undefined) return;
    const ids = new Set(orderIds ? orderIds.split(",") : []);
    void fetch("/api/dashboard/inbox", {
      method: "POST", cache: "no-store", signal: cancellation.signal,
      headers: { Authorization: "Bearer " + token, "X-Tiyin-Business": business, "Content-Type": "application/json" },
      body: JSON.stringify({ action: "feed", orders: [...ids] }),
    }).then(async response => {
      if (!response.ok) throw Error();
      const feed: InboxMetadata = await response.json();
      const unread = new Set(feed.events.filter(event => ids.has(event.order_id) &&
        Object.hasOwn(eventNames, event.kind) && !feed.marks[event.key]?.read &&
        !feed.marks["order:" + event.order_id]?.archived).map(event => event.key));
      if (!cancellation.signal.aborted) setEvents({ key: business, value: unread.size });
    }).catch(() => {
      if (!cancellation.signal.aborted) setEvents({ key: business, value: null });
    });
    return () => cancellation.abort();
  }, [business, token, orderIds, version, previewCounts]);
  return {
    orders: previewCounts ? previewCounts.orders ?? null : orders?.key === periodKey ? orders.value : undefined,
    clients: previewCounts ? previewCounts.clients ?? null : clients?.key === business ? clients.value : undefined,
    events: previewCounts || orderIds === undefined ? null : events?.key === business ? events.value : undefined,
  };
}

function Metric({ title, note, icon, value, open }: {
  title: string; note: string; icon: ReactNode; value?: number | string | null; open: () => void;
}) {
  return <button type="button" className="ui-panel os-work-metric" onClick={open}>
    <span className="os-work-icon" aria-hidden>{icon}</span>
    <span>{title}</span><strong>{value ?? "—"}</strong>
    <small>{value === undefined ? "Загрузка…" : value === null ? "Нет данных" : note}</small>
  </button>;
}

function Publications({ business, token, enabled }: { business: string; token: string; enabled: boolean }) {
  const [data, setData] = useState<{ business: string; connections: Connection[] }>();
  useEffect(() => {
    if (!token || !enabled) return;
    const controller = new AbortController();
    const params = new URLSearchParams({ action: "workspace", businessId: business });
    void fetch("/api/telegram/managed/settings?" + params, {
      cache: "no-store", signal: controller.signal, headers: { Authorization: "Bearer " + token },
    }).then(async response => {
      if (!response.ok) throw Error();
      const result = await response.json() as { shops: Connection[] };
      const connections = result.shops.filter(shop => shop.businessId === business && shop.botId && shop.username);
      if (!controller.signal.aborted) setData({ business, connections });
    }).catch(() => {
      if (!controller.signal.aborted) setData(undefined);
    });
    return () => controller.abort();
  }, [business, token, enabled]);
  if (data?.business !== business || !data.connections.length) return null;
  return <section className="os-section" aria-labelledby="os-publications">
    <h2 id="os-publications">Мои публикации</h2>
    <div className="ui-panel os-work-list">{data.connections.map(item => {
      const path = "/business/telegram?" + new URLSearchParams({ app: item.id, from: "os" });
      return <div className="os-work-connection" key={item.id}>
        <div className="os-work-connection-label"><span className="os-work-icon" aria-hidden><Bot size={19} /></span>
          <div><strong>{item.name}</strong><p>@{item.username}{item.channel ? " · " + item.channel : ""}</p></div>
        </div>
        <div className="os-work-actions">
          {item.enabled !== false && <Link className="os-section-link" href={path + "&compose=1"}><Plus size={16} /> Новая публикация</Link>}
          <Link className="os-section-link" href={path + "#publications"}>История</Link>
        </div>
      </div>;
    })}</div>
  </section>;
}

function Growth({ business, apps, stats }: { business: string; apps: WorkspaceApp[]; stats: () => void }) {
  const [appId, select] = useState<string>();
  const [choose, setChoose] = useState(false);
  const app = apps.find(item => item.id === appId);
  if (!apps.length) return null;
  return <section className="os-section" aria-labelledby="os-growth">
    <h2 id="os-growth">Развитие</h2>
    <div className="ui-panel os-work-list">
      <MenuRow icon={<Link2 size={19} />} title="Ссылки для кампаний" description="Создание ссылок с метками"
        onClick={() => apps.length === 1 ? select(apps[0].id) : setChoose(true)} />
      <MenuRow icon={<BarChart3 size={19} />} title="Статистика витрин" description="Переходы и источники" onClick={stats} />
    </div>
    {choose && <BottomSheet open title="Выберите приложение" mode="half" onClose={() => setChoose(false)}>
      {apps.map(item => <MenuRow key={item.id} title={item.name} icon={<Link2 size={19} />}
        onClick={() => { setChoose(false); select(item.id); }} />)}
    </BottomSheet>}
    {app && <BottomSheet open title="Ссылки для кампаний" mode="full" onClose={() => select(undefined)}>
      <StorefrontTraffic business={business} app={app.id} mode="links" name={app.name}
        url={new URL("/apps/" + app.id, window.location.origin).href} />
    </BottomSheet>}
  </section>;
}

export function Workstation({ business, token, period, selectPeriod, turnover, turnoverError, orderIds, activityVersion,
  apps, busy, warning, telegramEnabled, growthEnabled, previewCounts, openProfile, finance, orders, clients, events, list, enter, create, stats, analytics }: {
  business: string; token: string; period: WorkspacePeriod; selectPeriod: (period: WorkspacePeriod) => void;
  turnover?: number; turnoverError?: boolean; orderIds?: string; activityVersion: string; apps: readonly WorkspaceApp[];
  busy: boolean; warning?: string; telegramEnabled: boolean; growthEnabled: boolean; previewCounts?: { orders?: number; clients?: number };
  openProfile: () => void; finance: () => void; orders: () => void; clients: () => void; events: () => void;
  list: () => void; enter: (id: string) => void; create: () => void; stats: () => void; analytics: () => void;
}) {
  const counts = useCounters(business, token, period, orderIds, activityVersion, previewCounts);
  const published = useMemo(() => apps.filter(item => item.published), [apps]);
  return <div className="os-home os-workspace" data-ui-theme="light">
    <header className="os-header">
      <div><h1>OS</h1><p>Моё рабочее пространство</p></div>
      <nav aria-label="Аккаунт"><button type="button" aria-label="Профиль пользователя" onClick={openProfile}><CircleUserRound size={22} /></button></nav>
    </header>
    <section className="os-section" aria-labelledby="os-work-metrics">
      <div className="os-section-line"><h2 id="os-work-metrics">Рабочие показатели</h2>
        <button type="button" className="os-section-link" onClick={analytics}>Аналитика</button>
      </div>
      <div className="ui-segments os-work-period" role="group" aria-label="Период оборота и заказов">
        {([[1, "Сегодня"], [7, "7 дней"], [30, "30 дней"]] as const).map(([value, label]) =>
          <button type="button" key={value} aria-pressed={value === period} onClick={() => selectPeriod(value)}>{label}</button>)}
      </div>
      <div className="os-work-metrics">
        <Metric title="Оборот" note="Подтверждённые оплаты" value={turnoverError ? null : turnover === undefined ? undefined : formatKZT(turnover)} icon={<WalletCards size={19} />} open={finance} />
        <Metric title="Заказы" note="За выбранный период" value={counts.orders} icon={<ShoppingBag size={19} />} open={orders} />
        <Metric title="Клиенты" note="Всего в базе" value={counts.clients} icon={<Users size={19} />} open={clients} />
        <Metric title="Новые события" note="Последние уведомления" value={counts.events} icon={<Bell size={19} />} open={events} />
      </div>
    </section>
    <MyApps {...{ items: apps, busy, warning, list, enter, create }} />
    <Publications key={business} business={business} token={token} enabled={telegramEnabled} />
    {growthEnabled && <Growth business={business} apps={published} stats={stats} />}
  </div>;
}
