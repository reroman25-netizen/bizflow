import { useEffect, useState } from "react";
import { Button } from "../ui/Button";
import { formatKZT } from "../../lib/format";
import "./checkout.css";
const lock = (key, fn) =>
  navigator.locks ? navigator.locks.request(key, fn) : fn();
export function ContinuePayment({ receipt, app, intent, onReview }) {
  const [pending, set] = useState(false),
    [error, show] = useState("");
  const provider = receipt.payment_provider;
  if (
    !["new", "in_progress"].includes(receipt.status) ||
    !["unpaid", "failed"].includes(receipt.payment_status) ||
    !["halyk", "freedom", "kaspi"].includes(provider)
  )
    return null;
  async function proceed(file) {
    if (pending) return;
    set(true);
    show("");
    try {
      const fields = {
        appId: app,
        intent,
        orderId: receipt.id,
        orderCode: receipt.order_code,
      };
      const headers = { "x-tiyin-csrf": "1" };
      if (provider === "kaspi") {
        const form = new FormData();
        for (const [key, value] of Object.entries(fields)) form.set(key, value);
        form.set("file", file);
        const r = await fetch("/api/orders/receipt", {
          method: "POST",
          headers,
          body: form,
        });
        if (!r.ok) throw Error();
        onReview();
        return;
      }
      const r = await fetch("/api/payments/" + provider + "/init", {
        method: "POST",
        headers: { ...headers, "Content-Type": "application/json" },
        body: JSON.stringify(fields),
      });
      const data = await r.json();
      if (!r.ok || !data.ok) throw Error();
      if (provider === "freedom") {
        const url = new URL(data.redirectUrl);
        if (
          url.protocol !== "https:" ||
          !/(^|\.)freedompay\.kz$/.test(url.hostname)
        )
          throw Error();
        location.assign(url.href);
        return;
      }
      if (
        ![
          "https://test-epay.homebank.kz/payform/payment-api.js",
          "https://epay.homebank.kz/payform/payment-api.js",
        ].includes(data.scriptUrl) ||
        !data.paymentObject
      )
        throw Error();
      await new Promise((ok, fail) => {
        const script = document.createElement("script");
        script.onload = ok;
        script.onerror = fail;
        script.src = data.scriptUrl;
        document.head.append(script);
      });
      window.halyk.pay(data.paymentObject);
    } catch {
      show(
        "Не удалось продолжить оплату. Проверьте статус заказа перед повтором.",
      );
    } finally {
      set(false);
    }
  }
  return (
    <>
      {provider === "kaspi" ? (
        <>
          {receipt.kaspi_url && (
            <a
              href={receipt.kaspi_url}
              target="_blank"
              rel="noopener noreferrer"
            >
              Открыть Kaspi Pay
            </a>
          )}
          <label>
            Отправить чек
            <input
              type="file"
              disabled={pending}
              accept="image/jpeg,image/png,image/webp,application/pdf"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) proceed(file);
              }}
            />
          </label>
        </>
      ) : (
        <Button loading={pending} onClick={() => proceed()}>
          Оплатить
        </Button>
      )}
      {error && <p role="alert">{error}</p>}
    </>
  );
}
export function Checkout({ app, cart, clear, back, apiBase }) {
  const fixture = location.pathname.startsWith("/pwa51/");
  const key = "tiyin:intent:" + app;
  const [quote, set] = useState(null),
    [busy, wait] = useState(false),
    [error, note] = useState(""),
    [receipt, done] = useState(null),
    [pay, payment] = useState(""),
    [receive, method] = useState(""),
    [use, redeem] = useState(false),
    [intent, identify] = useState("");
  const lines = cart.items.map(({ id, quantity }) => ({ id, quantity }));
  const send = async (action, id, data = {}) => {
    const r = await fetch((apiBase || location.pathname) + "/checkout", {
      method: "POST",
      headers: { "content-type": "application/json", "x-tiyin-csrf": "1" },
      cache: "no-store",
      body: JSON.stringify({ action, id, ...data }),
      signal: AbortSignal.timeout(12000),
    });
    const value = await r.json();
    if (!r.ok) throw Error(value.error || "Попробуйте снова");
    return value;
  };
  async function run(fields) {
    wait(true);
    note("");
    try {
      await lock(key, async () => {
        let id = intent || localStorage.getItem(key);
        if (!id) {
          id = crypto.randomUUID();
          localStorage.setItem(key, id);
        }
        identify(id);
        let value;
        if (fields) {
          localStorage.setItem(key + ":submitted", id);
          try {
            value = await send("confirm", id, {
              ...fields,
              pay,
              receive,
              use,
              lines,
              stamp: quote.stamp,
            });
          } catch (e) {
            value = await send("status", id);
            if (!value.receipt) throw e;
          }
        } else {
          if (localStorage.getItem(key + ":submitted") === id) {
            value = await send("status", id);
          }
          if (!value?.receipt) value = await send("quote", id, { lines });
        }
        if (value.receipt) {
          done(value.receipt);
          if (localStorage.getItem(key) === id) {
            localStorage.setItem(key + ":last", id);
            await clear();
            localStorage.removeItem(key + ":submitted");
            localStorage.removeItem(key);
          }
          return;
        }
        set(value);
        payment(value.payments[0] || "");
        method(value.methods[0] || "");
        redeem(false);
        if (value.changed || value.total !== cart.total)
          note(
            "Условия изменились. Проверьте новую сумму и подтвердите ещё раз.",
          );
      });
    } catch (e) {
      note(
        e.message && /^[А-Я]/.test(e.message)
          ? e.message
          : "Соединение прервалось. Проверьте результат перед повтором.",
      );
    } finally {
      wait(false);
    }
  }
  useEffect(() => {
    run();
  }, []);
  const rate = receive === "courier" && quote?.courier ? quote.courier : quote;
  const fee = receive === "pickup" ? 0 : rate?.fee || 0;
  const total = (quote?.total || 0) + fee;
  const spend = use
    ? Math.min(
        quote.balance,
        Math.floor((total * Math.min(100, Math.max(0, quote.limit))) / 100),
      )
    : 0;
  if (receipt)
    return (
      <div className="pc-check">
        <h2>Заказ принят</h2>
        <strong>{receipt.order_code}</strong>
        <p>
          {receipt.delivery_method} · {receipt.payment_method}
        </p>
        <h2>{formatKZT(receipt.total_price)}</h2>
        <p>
          {receipt.payment_status === "paid"
            ? "Оплачен"
            : receipt.payment_status === "pending_review"
              ? "Чек на проверке"
              : "Не оплачен"}{" "}
          {fixture && "· Тестовый заказ"}
        </p>
        {!fixture && (
          <ContinuePayment
            receipt={receipt}
            app={app}
            intent={intent}
            onReview={() =>
              done({ ...receipt, payment_status: "pending_review" })
            }
          />
        )}
        {fixture &&
          receipt.payment_method === "Kaspi Pay" &&
          receipt.payment_status === "unpaid" && (
            <Button
              loading={busy}
              onClick={async () => {
                wait(true);
                try {
                  done((await send("receipt", intent)).receipt);
                } catch {
                  note("Проверьте состояние заказа.");
                } finally {
                  wait(false);
                }
              }}
            >
              Отправить тестовый чек
            </Button>
          )}
        {error && <p role="alert">{error}</p>}
        <Button className="pc-main" onClick={back}>
          Готово
        </Button>
      </div>
    );
  return (
    <form
      className="pc-check"
      onSubmit={(e) => {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        run(Object.fromEntries(f));
      }}
    >
      <h2>Оформление заказа</h2>
      {fixture && (
        <small>Тестовый стенд · Без реальных платежей и доставки</small>
      )}
      {quote && (
        <>
          <label>
            Имя
            <input
              required
              autoComplete="given-name"
              name="name"
              maxLength={80}
            />
          </label>
          <label>
            Телефон
            <input
              required
              type="tel"
              name="phone"
              autoComplete="tel"
              placeholder="+7 700 000 00 00"
              maxLength={24}
            />
          </label>
          <label>
            Получение
            <select value={receive} onChange={(e) => method(e.target.value)}>
              {quote.methods.map((k) => (
                <option key={k} value={k}>
                  {quote.labels[k]}
                </option>
              ))}
            </select>
          </label>
          {receive === "pickup" ? (
            <small>{quote.pickup}</small>
          ) : (
            <label>
              Адрес доставки
              <input required name="address" maxLength={300} />
            </label>
          )}
          <label>
            Оплата
            <select value={pay} onChange={(e) => payment(e.target.value)}>
              {quote.payments.map((k) => (
                <option key={k} value={k}>
                  {quote.labels[k]}
                </option>
              ))}
            </select>
          </label>
          <label>
            Комментарий
            <input name="comment" maxLength={500} />
          </label>
          {quote.balance > 0 && (
            <label>
              <input
                type="checkbox"
                checked={use}
                onChange={(e) => redeem(e.target.checked)}
              />{" "}
              Использовать бонусы · {formatKZT(quote.balance)}
            </label>
          )}
          <div>
            Товары · {formatKZT(quote.total)}
            <br />
            Доставка · {formatKZT(fee)}
            {use && <p>Бонусы −{formatKZT(spend)}</p>}
          </div>
          <strong>Итого · {formatKZT(total - spend)}</strong>
          {!pay || !receive ? (
            <p>Способы оплаты или получения отключены</p>
          ) : receive !== "pickup" && rate.min ? (
            <p>Минимум для доставки · {formatKZT(rate.min)}</p>
          ) : (
            <Button className="pc-main" loading={busy}>
              Подтвердить заказ
            </Button>
          )}
        </>
      )}
      {error && <p role="alert">{error}</p>}
      {(!quote || error) && (
        <button type="button" disabled={busy} onClick={() => run()}>
          Проверить результат
        </button>
      )}
      <button type="button" disabled={busy} onClick={back}>
        Вернуться в корзину
      </button>
    </form>
  );
}
