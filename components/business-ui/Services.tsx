import { ChevronRight } from "lucide-react";
import { ServiceArt, type Service } from "./ServiceArt";

const services: Record<Service, [string, string, string]> = {
  apps: ["Мои приложения", "APPS", "Создание и управление"],
  products: ["Каталог", "CATALOG", "Товары, услуги и категории"],
  catalog: ["Витрина", "STOREFRONT", "Оформление, ссылки и QR"],
  payments: ["Оплаты", "PAY", "Способы оплаты и счета"],
  delivery: ["Доставка", "DELIVERY", "Курьеры и тарифы"],
  crm: ["Клиенты", "CRM", "Заказы и бонусы клиентов"],
  analytics: ["Аналитика", "ANALYTICS", "Продажи и источники заказов"],
  cashback: ["Лояльность", "LOYALTY", "Кешбэк и начисления"],
  ai: ["Интеллект", "INTELLIGENCE", "Диалоги и настройка AI"],
};
export function ServiceGrid({
  open,
  details,
}: {
  open: (key: Service) => void;
  details: Partial<Record<Service, string>>;
}) {
  return (
    <div className="service-grid">
      {(Object.keys(services) as Service[]).filter(key=>key!=="products").map((key) => {
        const [title, brand, description] = services[key];
        return (
          <button
            key={key}
            type="button"
            className="service-tile"
            onClick={() => open(key)}
          >
            <ChevronRight className="service-go" size={16} />
            <ServiceArt kind={key} />
            <small>TIYIN {brand}</small>
            <strong>{title}</strong>
            <span className="tb-muted">{details[key] || description}</span>
          </button>
        );
      })}
    </div>
  );
}
export function Summary({
  kind,
  title,
  children,
}: {
  kind: Service;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section className="service-summary tb-row">
      <div className="tb-grow">
        <span className="service-brand">TIYIN {services[kind][1]}</span>
        <strong>{title}</strong>
        <p>{children}</p>
      </div>
      <ServiceArt kind={kind} />
    </section>
  );
}
