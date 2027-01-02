import { confirmed, day, periodStart, summarize } from "./finance";
import type { Order } from "@/lib/types";

export type AppPeriod = 1 | 7 | 30 | "all";

export function appAnalytics(orders: Order[], business: string, period: AppPeriod, now: number) {
  // The server already restricts orders by app and owner. Keep the same finance
  // definition of a confirmed sale and the same Kazakhstan calendar boundaries.
  const start = period === "all" ? -Infinity : periodStart(period, now);
  const scoped = orders.filter(order => order.business_id === business);
  const recent = scoped.filter(order => {
    const time = Date.parse(order.created_at);
    return time >= start && time <= now && Number.isFinite(time);
  });
  const entries = confirmed(scoped, business);
  const allTime = () => {
    const rows = entries.filter(entry => entry.time <= now);
    const total = rows.reduce((sum, row) => sum + row.amount, 0);
    if (!rows.length) return { rows, total, previous: 0, change: null, bins: [] };
    const first = periodStart(1, rows[rows.length - 1].time);
    const count = Math.floor((now - first) / day) + 1;
    const step = Math.max(1, Math.ceil(count / 30)) * day;
    const bins = Array.from({ length: Math.ceil(count * day / step) }, (_, index) => ({
      time: first + index * step, amount: 0,
    }));
    for (const row of rows) bins[Math.floor((row.time - first) / step)].amount += row.amount;
    return { rows, total, previous: 0, change: null, bins };
  };
  const sales = period === "all" ? allTime() : summarize(entries, period, now);
  const sources = new Map<string, number>();
  for (const row of recent) {
    const source = row.source || "unknown";
    sources.set(source, (sources.get(source) ?? 0) + 1);
  }
  const newOrders = scoped.filter(order => order.status === "new").length;
  return { sales, recent, newOrders, sources: [...sources].sort((a, b) => b[1] - a[1]) };
}
