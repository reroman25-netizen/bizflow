import { Send } from "lucide-react";
import { BookOpen, CircleHelp, CreditCard, Headphones, Megaphone, Package, Smartphone, Truck } from "lucide-react";
import type { BusinessDestination } from "@/lib/tiyinOsRoutes";

export const services = [
  { id: "apps", title: "TIYIN APPS", description: "Создание и управление приложениями", icon: Smartphone, tone: "blue" },
  { id: "telegram", title: "TIYIN TELEGRAM", description: "Боты, каналы и публикации", icon: Send, tone: "blue" },
  { id: "catalog", title: "TIYIN CATALOG", description: "Товары и услуги", icon: Package, tone: "violet" },
  { id: "pay", title: "TIYIN PAY", description: "Приём платежей и счета", icon: CreditCard, tone: "green" },
  { id: "delivery", title: "TIYIN DELIVERY", description: "Организация доставки", icon: Truck, tone: "orange" },
] as const satisfies ReadonlyArray<{ id: BusinessDestination; title: string; description: string; icon: typeof Smartphone; tone: string }>;

export type Banner = {
  id: string;
  destination: BusinessDestination;
  label: string;
  title: string;
  description: string;
  action: string;
  tone: "violet" | "blue";
  icon: typeof Smartphone;
  image?: string;
};

export const banners = [
  {
    id: "apps", destination: "apps", label: "TIYIN APPS", title: "Ваш бизнес. Ваше приложение.",
    description: "Витрина, каталог и заказы в одном приложении.",
    action: "Создать приложение", tone: "violet", icon: Smartphone, image: "/tiyin-os/apps-banner.webp",
  },
  {
    id: "pay", destination: "pay", label: "TIYIN PAY", title: "Выставляйте счета онлайн",
    description: "Настройте способы оплаты и отправляйте клиентам ссылку на счёт.",
    action: "Открыть TIYIN PAY", tone: "blue", icon: CreditCard,
  },
] as const satisfies readonly Banner[];

export const promotion = {
  title: "Развивайтесь вместе с TIYIN",
  description: "Советы и инструкции для вашего бизнеса",
};

export const information = [
  { id: "news", title: "Новости платформы", icon: Megaphone, tone: "blue" },
  { id: "learn", title: "Обучение и инструкции", icon: BookOpen, tone: "violet" },
  { id: "support", title: "Помощь и поддержка", icon: Headphones, tone: "green" },
  { id: "about", title: "О TIYIN OS", icon: CircleHelp, tone: "neutral" },
] as const;
