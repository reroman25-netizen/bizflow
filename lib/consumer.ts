export type Company = {
  id: string;
  name: string;
  slug: string;
  city: string | null;
  category: string | null;
  logo_url: string | null;
  listed: boolean;
  mine: boolean;
};
export type Item = {
  id: string;
  business_id: string;
  name: string;
  category: string | null;
  price: number;
  old_price: number | null;
  item_type: string | null;
};
export type Purchase = {
  id: string;
  business_id: string;
  order_code: string;
  status: string;
  total_price: number;
  created_at: string;
  delivery_method: string | null;
};
export type Consumer = {
  sync?: { rev: number; prefs: Record<string, unknown> } | null;
  linked?: string[];
  verified?: boolean;
  account: null | { id: string; name: string; providers: string[] };
  companies: Company[];
  popular: string[];
  items: Item[];
  balances: { business_id: string; amount: number }[];
  orders: Purchase[];
  chats: {
    business_id: string;
    snippet: string;
    unread: number;
    updated_at: string;
  }[];
};
export const widgets = {
  bonus: "Бонусы",
  active: "Заказы и записи",
  favorites: "Избранное",
  services: "Сервисы",
  offers: "Предложения",
  recent: "Недавно открытые",
  popular: "Популярные",
} as const;
export type Widget = keyof typeof widgets;
export type Service = {
  name: string;
  description: string;
  icon: string;
  route: string;
  category: string;
  status: "planned" | "active";
  permissions: string[];
  widgets: Widget[];
};
export const businessService: Service = {
  name: "Кабинет бизнеса",
  description: "Каталог, заказы, финансы и управление компанией",
  icon: "business",
  route: "/business",
  category: "Бизнес",
  status: "active",
  permissions: [],
  widgets: ["services"],
};
export const services: Service[] = [
  ["earn", "TIYIN EARN", "Оплачиваемые задания", "Доход"],
  ["reward", "TIYIN REWARD", "Награды от брендов", "Доход"],
  ["power", "TIYIN POWER", "Совместные покупки", "Покупки"],
  ["swap", "TIYIN SWAP", "Алгоритмический обмен", "Покупки"],
  ["mission", "TIYIN MISSION", "Достижение целей", "Личное"],
  ["price", "TIYIN PRICE", "Сравнение цен", "Покупки"],
  ["taxi", "TIYIN TAXI", "Поездки", "Транспорт"],
  ["ai", "TIYIN AI", "Персональный помощник", "Личное"],
  ["garage", "Мой гараж", "Автомобили и обслуживание", "Транспорт"],
  ["receipts", "Гарантии и чеки", "Документы о покупках", "Покупки"],
  ["family", "Семья", "Семейное пространство", "Личное"],
].map(([key, name, description, category]) => ({
  name,
  description,
  category,
  icon: key,
  route: "/services/" + key,
  status: "planned",
  permissions: ["consumer"],
  widgets: ["services"],
}));
export type RewardTask = {
  origin: { provider: string; externalId: string; campaignId: string };
  advertiserWorkspace: string;
  state: "available" | "started" | "submitted" | "verified" | "rejected";
  verificationRef?: string;
  payout: "unavailable" | "pending" | "settled";
};
