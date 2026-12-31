import type { Order } from "../../lib/types";
export type Entry = {
  id: string;
  code: string;
  time: number;
  amount: number;
  source: string;
  method: string;
};
export const hour = 3600000,
  day = 24 * hour,
  zone = 5 * hour;
type PaymentOrder = Pick<Order, "id" | "order_code" | "created_at" | "total_price" | "business_id" | "payment_status" | "payment_provider" | "payment_method" | "source">;
export function confirmed(rows: PaymentOrder[], business: string) {
  const entries = new Map<string, Entry>();
  for (const o of rows) {
    const time = Date.parse(o.created_at),
      amount = Number(o.total_price);
    if (
      !business ||
      o.business_id !== business ||
      o.payment_status !== "paid" ||
      !Number.isFinite(time) ||
      !Number.isFinite(amount) ||
      amount <= 0
    )
      continue;
    const raw = o.payment_provider || o.payment_method || "Не указан";
    const method =
      (
        {
          kaspi: "Kaspi",
          "kaspi pay": "Kaspi",
          halyk: "Halyk ePay",
          freedom: "FreedomPay",
        } as Record<string, string>
      )[raw.toLowerCase()] || raw;
    entries.set(o.id, {
      id: o.id,
      code: o.order_code,
      time,
      amount,
      source: o.source || "unknown",
      method,
    });
  }
  return [...entries.values()].sort((a, b) => b.time - a.time);
}
export function periodStart(days: number, now: number) {
  return Math.floor((now + zone) / day) * day - zone - (days - 1) * day;
}
export function summarize(
  entries: Entry[],
  days: number,
  now: number,
  source = "",
  method = "",
) {
  const start = periodStart(days, now);
  const step = days === 1 ? hour : day;
  const bins = Array.from(
    { length: Math.floor((now - start) / step) + 1 },
    (_, i) => ({ time: start + i * step, amount: 0 }),
  );
  const rows: Entry[] = [];
  let total = 0,
    previous = 0;
  for (const e of entries) {
    if (
      (source && e.source !== source) ||
      (method && e.method !== method) ||
      e.time > now
    )
      continue;
    if (e.time >= start) {
      rows.push(e);
      total += e.amount;
      bins[Math.floor((e.time - start) / step)].amount += e.amount;
    } else if (e.time >= start - days * day && e.time <= now - days * day)
      previous += e.amount;
  }
  return {
    rows,
    total,
    bins,
    previous,
    change: previous ? (total / previous - 1) * 100 : null,
  };
}
