export const telegramEvents = {
  placed: ["Заказ оформлен", "Здравствуйте, {имя}! Заказ №{номер} оформлен на сумму {сумма} ₸."],
  accepted: ["Заказ принят", "Заказ №{номер} принят."],
  paid: ["Оплата подтверждена", "Оплата заказа №{номер} подтверждена."],
  preparing: ["Заказ готовится", "Готовим заказ №{номер}."],
  ready: ["Заказ готов к выдаче", "Заказ №{номер} готов к выдаче."],
  courier: ["Заказ передан курьеру", "Заказ №{номер} у курьера."],
  completed: ["Заказ выполнен", "Заказ №{номер} выполнен. Спасибо!"],
  cancelled: ["Заказ отменён", "Заказ №{номер} отменён."],
  bonus: ["Начислены бонусы", "За заказ №{номер} начислено бонусов: {бонусы}."],
} as const;
export type TelegramEvent = keyof typeof telegramEvents;

export type TelegramPost = {
  text: string;
  format?: "plain" | "basic";
  media?: { path: string; kind: "photo" | "video" };
  buttons?: { text: string; url: string }[];
  contact?: boolean;
  bonus?: boolean;
};
export type TelegramTemplates = Partial<Record<TelegramEvent, { enabled: boolean; text: string }>>;

export function renderTelegramTemplate(text: string, values: Record<string, string>) {
  return text.replace(/\{(номер|имя|сумма|статус|бонусы)\}/g, (_, key) => values[key] ?? "");
}

export function telegramHtml(text: string, format?: TelegramPost["format"]) {
  const escaped = text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  if (format !== "basic") return escaped;
  return escaped
    .replace(/\*\*([^*\n]+)\*\*/g, "<b>$1</b>")
    .replace(/__([^_\n]+)__/g, "<i>$1</i>");
}
