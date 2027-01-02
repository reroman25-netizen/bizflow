import type { Order } from "@/lib/types";

export type InboxTab = "all" | "orders" | "messages" | "events";
export type InboxMark = { read?: boolean; archived?: boolean };
export type InboxEvent = { key: string; order_id: string; kind: string; at: string };
export type InboxMetadata = {
  telegramMilestones?: boolean;
  origins: { id: string; app: string; name: string }[];
  events: InboxEvent[];
  marks: Record<string, InboxMark>;
};
export type InboxThread = {
  id: string; name: string; snippet: string; updatedAt: string; unread: number;
  scope: "customer" | "support"; channel?: "telegram"; archived: boolean;
};
export type InboxAi = { id: string; channel: string; customer_name?: string; client_name?: string;
  summary?: string; last_message_at: string; tag?: string };
export type InboxSource = { id: string; name: string; logo?: string; tone?: string };
export const blankInbox: InboxMetadata = { origins: [], events: [], marks: {} };
export const statusNames = { new: "Новый", in_progress: "В работе", done: "Завершён", cancelled: "Отменён" };
export const eventNames: Record<string, string> = {
  payment_paid: "Оплата получена", payment_failed: "Оплата не прошла", receipt: "Чек загружен",
  delivery_courier_found: "Курьер назначен", delivery_picked_up: "Заказ в пути", delivery_delivered: "Заказ доставлен",
  delivery_cancelled: "Доставка отменена", delivery_failed: "Доставка не выполнена",
};
const channels: Record<string, string> = {
  web: "Витрина", whatsapp: "WhatsApp", instagram: "Instagram", telegram: "Telegram",
};
export function inboxSource(order: Order, origins: Map<string, InboxMetadata["origins"][number]>, logos: Record<string, string>): InboxSource {
  const app = origins.get(order.id);
  if (order.source === "invoice") return { id: "invoice", name: "TIYIN PAY", tone: "pay" };
  if (app) return { id: app.app, name: app.name, logo: logos[app.app] };
  const channel = order.source || "web";
  return { id: channel, name: channels[channel] || "Заказ бизнеса" };
}
export function aiSource(channel: string): InboxSource {
  return { id: "ai:" + channel, name: channels[channel] || "TIYIN AI", tone: "message" };
}
export function payName(order: Order) {
  if (order.payment_status === "paid") return "Оплачен";
  if (order.payment_status === "pending_review") return "Чек на проверке";
  if (order.payment_status === "failed") return "Оплата не прошла";
  if (order.payment_provider === "cash" || /налич|при получении/i.test(order.payment_method || "")) return "Оплата при получении";
  return /kaspi/i.test(order.payment_provider || order.payment_method || "") ? "Ожидает чек" : "Ожидает оплату";
}
export const timeLabel = (at: string) => {
  const date = new Date(at);
  if (!Number.isFinite(date.valueOf())) return "";
  const zone = "Asia/Almaty";
  const day = (value: Date) => value.toLocaleDateString("ru-RU", { timeZone: zone });
  return date.toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit", timeZone: zone }) +
    (day(date) === day(new Date()) ? "" : " · " + date.toLocaleDateString("ru-RU", { day: "numeric", month: "short", timeZone: zone }));
};
