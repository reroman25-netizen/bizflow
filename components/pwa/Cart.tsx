import { Checkout, ContinuePayment } from "./Checkout";
import { useCallback, useEffect, useRef, useState } from "react";
import { Package, ShoppingBag, Trash2 } from "lucide-react";
import { Sheet } from "../ui/Sheet";
import { Button } from "../ui/Button";
import { Gallery } from "../storefront/Controls";
import { CartStepper } from "../storefront/CartStepper";
import { formatKZT } from "../../lib/format";
import { getProductPhotos, discount, BADGE_META } from "../../lib/storeProduct";
import {
  parseLines,
  quote,
  maxLines,
  maxQuantity,
  type Stored,
  type Quote,
} from "../../lib/pwaCart";
import type { Product, View } from "./Renderer";
import "./cart.css";

type Change = { id: string; delta: number; seen?: number } | "clear";
const empty: Quote = { items: [], total: 0, count: 0 };
export function useCart(view: View, isPublic: boolean) {
  const key =
    isPublic && view.scope
      ? "tiyin:pwa:cart:1:" + view.scope.business + ":" + view.scope.app
      : "";
  const [cart, set] = useState(empty),
    [message, notify] = useState(""),
    [error, fail] = useState(""),
    [busy, wait] = useState(false);
  const storageFailed = useRef(false),
    memory = useRef<Stored[]>([]),
    queue = useRef(Promise.resolve()),
    products = useRef(view.products);
  products.current = view.products;
  const update = useCallback(
    (op?: Change) => {
      const run = async () => {
        let lines = memory.current,
          local = !!key && !storageFailed.current;
        if (local) {
          try {
            const raw = localStorage.getItem(key);
            const parsed =
              raw === null
                ? []
                : raw.length < 32000
                  ? parseLines(JSON.parse(raw), true)
                  : null;
            if (!parsed) throw new SyntaxError();
            lines = parsed;
          } catch (e) {
            if (e instanceof SyntaxError) {
              lines = [];
              notify("Повреждённая корзина очищена");
            } else local = false;
          }
        }
        if (op === "clear") lines = [];
        else if (op) {
          const found = lines.find((l) => l.id === op.id);
          const quantity =
            op.delta === 0 ? 0 : (found?.quantity ?? 0) + op.delta;
          if (
            quantity > maxQuantity ||
            (!found && quantity > 0 && lines.length >= maxLines)
          ) {
            notify("Лимит — 99 единиц и 100 позиций");
            return;
          }
          if (quantity <= 0) lines = lines.filter((l) => l.id !== op.id);
          else if (found)
            lines = lines.map((l) => (l === found ? { ...l, quantity } : l));
          else lines = [...lines, { id: op.id, quantity, seen: op.seen }];
        }
        const request = lines.map(({ id, quantity }) => ({ id, quantity }));
        let checked: Quote;
        if (isPublic) {
          if (!key) throw Error();
          const r = await fetch(location.pathname + "/cart", {
            method: "POST",
            cache: "no-store",
            credentials: "same-origin",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(request),
            signal: AbortSignal.timeout(10000),
          });
          if (!r.ok) throw Error();
          checked = await r.json();
        } else checked = quote(request, products.current);
        const changes: string[] = [];
        const next = checked.items.map(({ id, name, price, quantity }, i) => {
          const prev = lines[i]?.seen;
          if (price !== undefined && prev !== undefined && prev !== price)
            changes.push(
              name +
                " · Цена изменилась с " +
                formatKZT(prev) +
                " до " +
                formatKZT(price),
            );
          return { id, quantity, seen: price ?? prev };
        });
        if (changes.length) notify(changes.join(" · "));
        else if (
          (!lines.length && op) ||
          checked.items.some((item) => item.price === undefined)
        )
          notify("");
        memory.current = next;
        if (local)
          try {
            const text = JSON.stringify(next);
            if (!next.length) {
              if (localStorage.getItem(key) !== null)
                localStorage.removeItem(key);
            } else if (localStorage.getItem(key) !== text)
              localStorage.setItem(key, text);
          } catch {
            local = false;
          }
        if (key && !local) {
          storageFailed.current = true;
          notify("Корзина доступна только в этой вкладке");
        }
        set(checked);
        fail("");
      };
      wait(true);
      const task = queue.current
        .then(async () => {
          if (key && navigator.locks) await navigator.locks.request(key, run);
          else await run();
        })
        .catch(() => {
          set(empty);
          fail("Не удалось проверить корзину. Повторите попытку.");
        });
      queue.current = task;
      return task.finally(() => {
        if (task === queue.current) wait(false);
      });
    },
    [key, isPublic],
  );
  useEffect(() => {
    if (!view.shop) return;
    void update();
    const reload = (e: StorageEvent) => {
      if (key && (e.key === null || e.key === key)) void update();
    };
    window.addEventListener("storage", reload);
    return () => window.removeEventListener("storage", reload);
  }, [update, view.products, view.shop, key]);
  return { cart, message, error, busy, update, clearNotice: () => notify("") };
}
type Model = ReturnType<typeof useCart>;
export function Price({ product: p }: { product: Product }) {
  const { hasDiscount, discountPct } = discount(p);
  return (
    <b className="pc-price">
      {formatKZT(p.price)}
      {hasDiscount && p.old_price && (
        <>
          <s>{formatKZT(p.old_price)}</s>
          <em>−{discountPct}%</em>
        </>
      )}
    </b>
  );
}
export function Labels({ p }: { p: Product }) {
  return (
    <>
      {p.badges?.map((k) =>
        Object.hasOwn(BADGE_META, k) &&
        !(k === "discount" && discount(p).hasDiscount) ? (
          <small key={k} className="pc-badge">
            {BADGE_META[k].label}
          </small>
        ) : null,
      )}
    </>
  );
}
export function Commerce({
  model,
  view,
  current,
  open,
  demo,
}: {
  model: Model;
  view: View;
  current: string;
  open: (s: string) => void;
  demo: boolean;
}) {
  const [qty, choose] = useState(1),
    [broken, hide] = useState<string[]>([]);
  const { cart, update, error, message, busy } = model;
  const p = view.products.find((x) => x.id === current);
  const photos = p
    ? getProductPhotos(p).filter(
        (url) =>
          !broken.includes(url) &&
          view.assets.some((a) => a.kind === "image" && a.url === url),
      )
    : [];
  const close = () => open("");
  const [checkout, begin] = useState(false);
  const [last, showLast] = useState("");
  const [payable, setPayable] = useState<null | Record<string, unknown>>(null);
  const [notice, receipt] = useState("");
  useEffect(() => {
    if (!view.checkout || !view.scope || demo) return;
    const key = "tiyin:intent:" + view.scope.app;
    try {
      showLast(localStorage.getItem(key + ":last") || "");
    } catch {}
  }, [view.checkout, view.scope?.app, demo, checkout]);
  async function checkLast() {
    setPayable(null);
    try {
      const r = await fetch(location.pathname + "/checkout", {
        method: "POST",
        cache: "no-store",
        headers: { "content-type": "application/json", "x-tiyin-csrf": "1" },
        body: JSON.stringify({ action: "status", id: last }),
      });
      const data = (await r.json()).receipt;
      if (!data) throw Error();
      if (data.payment_provider) setPayable(data);
      receipt(
        data.order_code +
          " · " +
          formatKZT(data.total_price) +
          " · " +
          (
            {
              new: "Принят",
              in_progress: "В работе",
              done: "Выполнен",
              cancelled: "Отменён",
            } as Record<string, string>
          )[data.status] +
          " · " +
          (data.payment_status === "paid" ? "Оплачен" : "Не оплачен"),
      );
    } catch {
      receipt("Нет доступа к заказу в этой сессии.");
    }
  }
  const basket = current === "cart";
  const title = basket ? "Корзина" : (p?.name ?? "Позиция недоступна");
  const pending = cart.items.find((i) => i.id === current)?.quantity ?? 0;
  const jump = () => {
    open("cart");
    void update();
  };
  return (
    <Sheet title={title} close={close}>
      <div className="pc-panel store-scroll">
        {checkout ? (
          <Checkout
            app={view.scope?.app}
            cart={cart}
            clear={() => update("clear")}
            back={() => {
              begin(false);
              if (!cart.items.length) close();
            }}
          />
        ) : (
          <>
            <h2>{title}</h2>
            {basket ? (
              <>
                {last && <button onClick={checkLast}>Последний заказ</button>}
                {notice && <p role="status">{notice}</p>}
                {payable && (
                  <ContinuePayment
                    app={view.scope?.app}
                    intent={last}
                    receipt={payable}
                    onReview={checkLast}
                  />
                )}
                {demo && <p>Демонстрационная корзина</p>}
                {busy && <small role="status">Проверяем цены…</small>}
                {error ? (
                  <>
                    <p role="alert">{error}</p>
                    <Button className="pc-main" onClick={() => void update()}>
                      Проверить снова
                    </Button>
                  </>
                ) : (
                  <>
                    {message && (
                      <button className="pc-note" onClick={model.clearNotice}>
                        {message}
                      </button>
                    )}
                    {!cart.items.length && !busy && (
                      <p className="pc-empty">
                        <ShoppingBag />В корзине пока пусто
                      </p>
                    )}
                    {cart.items.map(({ id, name, price, quantity }) => (
                      <section key={id} className="pc-line">
                        {price === undefined ? (
                          <>
                            <strong>Позиция недоступна · {quantity} шт.</strong>
                            <span>Не входит в сумму</span>
                            <button
                              aria-label="Удалить недоступную позицию"
                              onClick={() => void update({ id, delta: 0 })}
                            >
                              <Trash2 size={18} /> Удалить
                            </button>
                          </>
                        ) : (
                          <>
                            <strong>{name}</strong>
                            <b>{formatKZT(price * quantity)}</b>
                            <span>
                              {formatKZT(price)} × {quantity}
                            </span>
                            <div className="pc-step">
                              <CartStepper
                                name={name!}
                                quantity={quantity}
                                minus={() => void update({ id, delta: -1 })}
                                plus={() => void update({ id, delta: 1 })}
                                limit={quantity >= maxQuantity}
                                remove={() => void update({ id, delta: 0 })}
                              />
                            </div>
                          </>
                        )}
                      </section>
                    ))}
                    {!!cart.items.length && (
                      <>
                        <div className="pc-total">
                          <strong>Итого · {cart.count} шт.</strong>
                          <b>{formatKZT(cart.total)}</b>
                        </div>
                        {view.checkout && !demo ? (
                          <Button
                            className="pc-main"
                            disabled={
                              busy ||
                              cart.items.some((i) => i.price === undefined)
                            }
                            onClick={() => begin(true)}
                          >
                            Оформить заказ
                          </Button>
                        ) : (
                          <p>Оформление заказа недоступно</p>
                        )}
                        <button
                          className="pc-clear"
                          onClick={() => void update("clear")}
                        >
                          Очистить корзину
                        </button>
                      </>
                    )}
                  </>
                )}
                <Button className="pc-main" onClick={close}>
                  Вернуться в каталог
                </Button>
              </>
            ) : p ? (
              <>
                {photos.length ? (
                  <div
                    onErrorCapture={(e) => {
                      if (e.target instanceof HTMLImageElement) {
                        const url = e.target.getAttribute("src");
                        if (url) hide((v) => [...v, url]);
                      }
                    }}
                  >
                    <Gallery
                      key={photos.join()}
                      photos={photos}
                      name={p.name}
                    />
                  </div>
                ) : (
                  <Package size={42} />
                )}
                <div className="pc-meta">
                  {[p.category, p.duration_label].filter(Boolean).join(" · ")}{" "}
                  <Labels p={p} />
                </div>
                <Price product={p} />
                {p.description && <p>{p.description}</p>}
                {view.shop && (
                  <>
                    <div className="pc-step">
                      <CartStepper
                        name={p.name}
                        quantity={qty}
                        minimum={qty === 1}
                        limit={qty + pending >= maxQuantity}
                        minus={() => choose((q) => q - 1)}
                        plus={() => choose((q) => q + 1)}
                      />
                    </div>
                    <Button
                      className="pc-main"
                      disabled={pending + qty > maxQuantity || busy}
                      onClick={() => {
                        open("cart");
                        void update({ id: p.id, delta: qty, seen: p.price });
                      }}
                    >
                      В корзину · {formatKZT(p.price * qty)}
                    </Button>
                    {!!cart.items.length && (
                      <Button className="pc-link" onClick={jump}>
                        Перейти в корзину
                      </Button>
                    )}
                  </>
                )}
              </>
            ) : (
              <p>Товар больше недоступен в этом приложении.</p>
            )}
          </>
        )}{" "}
      </div>
    </Sheet>
  );
}
