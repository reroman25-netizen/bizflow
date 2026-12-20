import { useEffect, useState } from "react";
import { ReceiptText, ShieldCheck, Truck } from "lucide-react";
import { BuyerHeading, BuyerBalance } from "../storefront/BuyerSummary";
import {
  OrderSummary,
  CLIENT_DELIVERY_STATUS,
} from "../storefront/OrderSummary";
import { formatKZT } from "../../lib/format";
import { Button } from "../ui/Button";
export function Buyer({ request, again, version, expired }) {
  const [data, set] = useState(null),
    [busy, wait] = useState(false);
  useEffect(() => {
    let seq = 0;
    const load = async () => {
      const ticket = ++seq;
      if (document.hidden) {
        set(null);
        return;
      }
      try {
        const next = await request("overview");
        if (seq === ticket) set(next);
      } catch {
        if (seq === ticket) {
          set({ state: "error" });
          expired?.();
        }
      }
    };
    load();
    const events = ["focus", "pageshow", "visibilitychange", "pagehide"];
    events.forEach((e) => window.addEventListener(e, load));
    const interval = setInterval(load, 30000);
    return () => {
      seq++;
      clearInterval(interval);
      events.forEach((e) => window.removeEventListener(e, load));
    };
  }, [version]);
  if (!data) return <p>Проверяем доступ…</p>;
  if (data.state === "error")
    return <p role="alert">Доступ закрыт. Обновите страницу.</p>;
  const link =
    data.canLink || data.state === "pending" ? (
      <article className="account">
        <ShieldCheck />
        <h2>Регистрация завершена</h2>
        {data.canLink ? (
          <>
            <p>
              Подключите профиль этого бизнеса, подтверждённый вашим аккаунтом.
              Затем войдите ещё раз.
            </p>
            <Button
              className="ui-primary"
              loading={busy}
              onClick={async () => {
                wait(true);
                try {
                  await request("link");
                  again();
                } catch {
                  set({ state: "error" });
                } finally {
                  wait(false);
                }
              }}
            >
              Подключить профиль
            </Button>
          </>
        ) : (
          <p>
            Подтверждённой связи с клиентом пока нет. История и бонусы
            недоступны.
          </p>
        )}
      </article>
    ) : null;
  if (data.state === "pending") return link;
  const { wallet, orders, profile } = data;
  return (
    <div className="buyer">
      {link}
      <div className="buyer-heading">
        <BuyerHeading signedIn name={profile.name || ""} />
      </div>
      {wallet ? (
        <BuyerBalance balance={wallet.balance}>
          <small>
            Кэшбэк {wallet.percent ?? 5}% · Оплата бонусами до{" "}
            {wallet.limit ?? 50}%
          </small>
        </BuyerBalance>
      ) : (
        <p className="off">
          {data.state === "unlinked"
            ? "Заказы доступны. Бонусная карта пока не привязана."
            : "Бонусная программа отключена"}
        </p>
      )}
      <h2>
        <ReceiptText size={20} /> Мои заказы
      </h2>
      {!orders.length && <article className="none">Заказов пока нет</article>}
      {orders.map((ord) => (
        <article className="history" key={ord.id}>
          <OrderSummary ord={ord} />
          {ord.payment_status !== "paid" &&
            ord.payment_status !== "pending_review" && (
              <small>
                {{
                  unpaid: "Не оплачен",
                  failed: "Ошибка оплаты",
                  refunded: "Возврат",
                }[ord.payment_status] || ord.payment_status}
              </small>
            )}
          <small>
            <Truck size={15} />
            {CLIENT_DELIVERY_STATUS[ord.delivery_status] || ord.delivery_method}
            {ord.delivery_fee > 0 && " · " + formatKZT(ord.delivery_fee)}
          </small>
          <small>
            {ord.payment_status === "paid" ? "Начислено" : "Начислено"}{" "}
            {formatKZT(ord.payment_status === "paid" ? ord.bonus_earned : 0)} ·
            Списано {formatKZT(ord.bonus_spent)}
          </small>
        </article>
      ))}
    </div>
  );
}
