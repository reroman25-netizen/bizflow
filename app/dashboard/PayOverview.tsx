import {
  CreditCard,
  Receipt,
  FilePlus2,
  History,
  Files,
  Settings,
  BarChart3,
} from "lucide-react";
import { MenuRow, Card } from "@/components/business-ui";
import { formatKZT } from "@/lib/format";
import type { Order, PaymentSettingsPublic } from "@/lib/types";

export const providers = {
  kaspi: "Kaspi Pay",
  halyk: "Halyk ePay",
  freedom: "Freedom Pay",
};
type Provider = keyof typeof providers;
export type PaymentPanel = "menu" | Provider | "invoice";
export type SettingsState = PaymentSettingsPublic | "loading" | "error";

export function status(key: Provider, s: SettingsState) {
  if (s === "loading") return "Проверяем настройки…";
  if (s === "error") return "Статус недоступен";
  if (key === "kaspi")
    return s.kaspi_pay_link?.trim() ? "Ссылка указана" : "Нет ссылки";
  if (!s[`${key}_api_enabled`]) return "API выключен";
  if (
    !s[`${key}_has_secret`] ||
    (key === "halyk"
      ? !s.halyk_client_id || !s.halyk_terminal_id
      : !s.freedom_merchant_id)
  )
    return "Настройка не завершена";
  return s[`${key}_test_mode`] ? "Тестовый режим" : "API включён";
}

function total(orders: Order[]) {
  return formatKZT(orders.reduce((sum, o) => sum + Number(o.total_price), 0));
}

// Dates belong to orders. There is no bank settlement timeline in this feed.
function Trend({ paid }: { paid: Order[] }) {
  const daily = new Map<string, number>();
  for (const o of paid) {
    const time = Date.parse(o.created_at);
    if (!Number.isFinite(time)) continue;
    const date = new Date(time + 5 * 3600000).toISOString().slice(0, 10);
    daily.set(date, (daily.get(date) || 0) + Number(o.total_price));
  }
  const dates = Array.from(daily.keys()).sort();
  if (dates.length < 2) return null;
  const max = Math.max(1, ...daily.values());
  const label = (d: string) => d.split("-").reverse().join(".");
  return (
    <details className="pay-chart">
      <summary>
        По дням с оплатами · {dates.length}
        <svg viewBox="0 0 320 66" preserveAspectRatio="none" aria-hidden>
          {dates.map((date, i) => {
            const h = (60 * (daily.get(date) ?? 0)) / max;
            const step = 320 / dates.length,
              w = Math.min(32, step * 0.75);
            return (
              <rect
                key={date}
                x={(i + 0.5) * step - w / 2}
                y={64 - h}
                width={w}
                height={h}
                rx={Math.min(5, w / 3)}
                fill="currentColor"
              />
            );
          })}
        </svg>
        <span className="flex justify-between">
          <span>{label(dates[0])}</span>
          <span>{label(dates[dates.length - 1])}</span>
        </span>
      </summary>
      {dates.map((d) => (
        <div key={d} className="flex justify-between">
          <span>{label(d)}</span>
          <strong>{formatKZT(daily.get(d)!)}</strong>
        </div>
      ))}
    </details>
  );
}
export function PayOverview({
  orders,
  error,
  periodPicker,
  settings,
  configure,
  create,
  showOrders,
  analytics,
}: {
  orders: Order[];
  error: boolean;
  periodPicker: React.ReactNode;
  settings: SettingsState;
  configure: (panel: PaymentPanel) => void;
  create: () => void;
  showOrders: (filter: "paid" | "invoice" | "checks") => void;
  analytics: () => void;
}) {
  const paid = orders.filter((o) => o.payment_status === "paid");
  const pending = orders.filter(
    (o) =>
      o.status !== "cancelled" &&
      (o.payment_status === "unpaid" || o.payment_status === "pending_review"),
  );
  return (
    <div className="tb-stack">
      <h1>TIYIN PAY</h1>
      <div className="pay-layout">
        <div className="tb-stack">
          <Card>
            <div aria-live="polite">
              <span className="tb-muted">Подтверждённые оплаты</span>
              {error ? (
                <p role="alert">Не удалось загрузить заказы.</p>
              ) : paid.length ? (
                <div className="tb-amount">{total(paid)}</div>
              ) : (
                <p>За период нет подтверждённых оплат</p>
              )}
            </div>
            {periodPicker}
            {!error && (
              <>
                <Trend paid={paid} />
                <div className="pay-counts">
                  <div>
                    Оплачено<strong>{paid.length}</strong>
                  </div>
                  <div>
                    Ожидают оплаты<strong>{pending.length}</strong>
                  </div>
                </div>
                <p className="tb-muted">
                  По дате создания загруженных заказов, UTC+5. В ожидании учтены
                  чеки на проверке.
                </p>
              </>
            )}
          </Card>
          <div className="workspace-actions pay-actions">
            <button type="button" onClick={create}>
              <FilePlus2 />
              Выставить счёт
            </button>
            <button type="button" onClick={() => showOrders("checks")}>
              <Receipt />
              Проверить чеки
            </button>
          </div>
        </div>
        <div className="tb-stack">
          <h2 className="tb-section">Способы оплаты</h2>
          <div className="tb-card tb-menu">
            {(Object.keys(providers) as Provider[]).map((key) => {
              const group = paid.filter(
                (o) =>
                  o.payment_provider === key ||
                  (!o.payment_provider &&
                    o.payment_method?.toLowerCase() === key),
              );
              return (
                <MenuRow
                  key={key}
                  icon={<CreditCard />}
                  title={providers[key]}
                  description={
                    status(key, settings) +
                    (!error && group.length
                      ? " · " + total(group) + " · " + group.length + " опл."
                      : "")
                  }
                  onClick={() => configure(key)}
                />
              );
            })}
          </div>
          <h2 className="tb-section">Управление</h2>
          <div className="tb-card tb-menu">
            <MenuRow
              icon={<History />}
              title="История оплат"
              description="Оплаченные заказы за всё время"
              onClick={() => showOrders("paid")}
            />
            <MenuRow
              icon={<Files />}
              title="Выставленные счета"
              description="Счета и ссылки на оплату"
              onClick={() => showOrders("invoice")}
            />
            <MenuRow
              icon={<BarChart3 />}
              title="Аналитика заказов"
              onClick={analytics}
            />
            <MenuRow
              icon={<Settings />}
              title="Страница счёта"
              description="Способы оплаты и поля счёта"
              onClick={() => configure("invoice")}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
