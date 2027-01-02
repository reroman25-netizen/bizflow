"use client";

import { useState } from "react";
import { ChartNoAxesCombined, ShoppingBag } from "lucide-react";
import { Card } from "@/components/business-ui";
import { formatKZT } from "@/lib/format";
import type { Order } from "@/lib/types";
import { Change, Chart } from "./Finance";
import { appAnalytics, type AppPeriod } from "./appAnalytics";
import { StorefrontTraffic } from "./StorefrontTraffic";

type Data = { orders: Order[]; business: string; unavailable: boolean };
const periods = [[1, "Сегодня", "today"], [7, "7 дней", "7d"], [30, "30 дней", "30d"], ["all", "Всё", "all"]] as const;
const statuses = [["new", "Новые"], ["in_progress", "В работе"], ["done", "Выполнены"], ["cancelled", "Отменены"]] as const;
const channels: Record<string, string> = {
  web: "Витрина", pwa: "Приложение", telegram: "Telegram", instagram: "Instagram",
  whatsapp: "WhatsApp", invoice: "Счёт", unknown: "Источник не указан",
};

export function AppSummary({ orders, business, unavailable, analytics, ordersScreen }: Data & {
  analytics: () => void; ordersScreen: () => void;
}) {
  const totals = unavailable ? null : appAnalytics(orders, business, 7, Date.now());
  return <div className="ta-overview-actions">
    <button type="button" className="tb-card ta-overview-tile" onClick={analytics}>
      <span className="tb-icon"><ChartNoAxesCombined size={20} /></span>
      <span>Аналитика</span><strong>{totals ? formatKZT(totals.sales.total) : "—"}</strong>
      <span className="tb-muted">Продажи за 7 дней</span>
    </button>
    <button type="button" className="tb-card ta-overview-tile" onClick={ordersScreen}>
      <span className="tb-icon"><ShoppingBag size={20} /></span>
      <span>Заказы</span><strong>{totals?.recent.length ?? "—"}</strong>
      <span className="tb-muted">За 7 дней{totals ? " · Новых " + totals.newOrders : ""}</span>
    </button>
  </div>;
}

export function AppAnalytics({ orders, business, app, unavailable, visitsEnabled }: Data & {
  app: string; visitsEnabled: boolean;
}) {
  const [period, setPeriod] = useState<AppPeriod>(7);
  const { sales, recent, sources } = appAnalytics(unavailable ? [] : orders, business, period, Date.now());
  const number = (n: number) => unavailable ? "—" : n;
  const money = (n: number) => unavailable ? "—" : formatKZT(n);
  const visitPeriod = periods.find(([value]) => value === period)![2];
  return <div className="ta-app-analytics">
    <div className="ta-analytics-hero">
      <h1>Аналитика приложения</h1>
      <p>Продажи и активность витрины</p>
      <Card>
        <div className="ta-sales-label">Подтверждённые продажи</div>
        <strong className="tb-amount">{money(sales.total)}</strong>
        {!unavailable && period !== "all" && <Change value={sales.change} />}
        {!unavailable && sales.rows.length > 0 ? <Chart
          key={String(period) + ":" + sales.bins[0].time + ":" + sales.bins.length} bins={sales.bins}
          days={period === "all" ? 30 : period} /> : !unavailable && <p className="tb-muted">За период нет подтверждённых продаж.</p>}
        <div className="ui-segments grid grid-cols-4" aria-label="Период аналитики">
          {periods.map(([value, title]) => <button key={value} type="button" aria-pressed={value === period}
            onClick={() => setPeriod(value)}>{title}</button>)}
        </div>
      </Card>
    </div>
    <div className="ta-analytics-metrics">
      {[
        ["Оборот", money(sales.total)],
        ["Средний чек", sales.rows.length ? money(Math.round(sales.total / sales.rows.length)) : "—"],
        ["Оплаченные заказы", number(sales.rows.length)],
        ["Возвраты", "Нет данных"],
      ].map(([title, value]) => <Card key={title}><span className="tb-muted">{title}</span><strong>{value}</strong></Card>)}
    </div>
    <Card><h2>Статусы заказов</h2>
      <dl className="ta-analytics-lines">{statuses.map(([value, title]) => <div key={value}>
        <dt>{title}</dt><dd>{number(recent.filter(order => order.status === value).length)}</dd>
      </div>)}</dl>
    </Card>
    <section className="ta-section"><h2>Клиенты и посещения</h2>
      <Card><p className="tb-muted">Данные о клиентах за период недоступны.</p></Card>
      {visitsEnabled ? <StorefrontTraffic business={business} app={app} selectedPeriod={visitPeriod} /> :
        <Card><p className="tb-muted">Данные о посещениях недоступны.</p></Card>}
    </section>
    <Card><h2>Источники заказов</h2>
      {sources.length ? <dl className="ta-analytics-lines">{sources.map(([source, count]) =>
        <div key={source}><dt>{channels[source] || source}</dt><dd>{count}</dd></div>)}</dl> :
        <p className="tb-muted">{unavailable ? "Нет данных." : "За период нет заказов."}</p>}
    </Card>
  </div>;
}
