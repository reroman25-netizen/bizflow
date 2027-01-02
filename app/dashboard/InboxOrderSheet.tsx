"use client";

import { useRef, useState, type ReactNode } from "react";
import { ArrowLeft, ChevronRight, Ellipsis, Maximize2, Minimize2, Package } from "lucide-react";
import { PrimaryButton } from "@/components/business-ui";
import { Sheet } from "@/components/ui/Sheet";
import { OrderDeliveryControl } from "@/components/OrderDeliveryControl";
import { OrderRecoveryControls } from "@/components/OrderRecoveryControls";
import { formatKZT } from "@/lib/format";
import type { DeliveryRecord, Order, OrderStatus, Product } from "@/lib/types";
import { eventNames, payName, statusNames, timeLabel, type InboxEvent, type InboxSource } from "./inboxData";

export type OrderSheetActions = {
  status: (id: string, value: OrderStatus) => Promise<boolean>;
  pay: (id: string) => Promise<boolean>;
  removeInvoice: (id: string, code: string) => Promise<boolean>;
  delivery: (id: string, value: DeliveryRecord) => void;
  archive: (id: string, value: boolean) => Promise<boolean>;
};

export function InboxOverlay({ title, subtitle, close, children, footer, busy, back }: {
  title: string; subtitle?: string; close: () => void; children: ReactNode; footer?: ReactNode; busy?: boolean; back?: () => void;
}) {
  const [mode, setMode] = useState<"large" | "full">("large");
  return <Sheet title={title} mode={mode} close={close} busy={busy}
    onModeChange={value => setMode(value === "full" ? "full" : "large")}>
    <div className="inbox-sheet">
      <header className="inbox-sheet-head">
        {back && <button type="button" className="inbox-icon-button" aria-label="К деталям заказа" onClick={back}><ArrowLeft size={18} /></button>}
        <div className="inbox-grow"><h2>{title}</h2>{subtitle && <span className="inbox-muted">{subtitle}</span>}</div>
        <button type="button" className="inbox-icon-button" aria-label={mode === "large" ? "Развернуть" : "Свернуть"}
          onClick={() => setMode(mode === "large" ? "full" : "large")}>
          {mode === "large" ? <Maximize2 size={17} /> : <Minimize2 size={17} />}
        </button>
      </header>
      <div className="inbox-sheet-scroll store-scroll" key={title}>{children}</div>
      {footer && <footer className="inbox-sheet-foot">{footer}</footer>}
    </div>
  </Sheet>;
}

type View = "order" | "payment" | "delivery" | "more" | "history";
type Confirm = { title: string; action: () => Promise<boolean> };

export function InboxOrderDetails({ order, source, initial, close, products, origin, delivery, token, events, archived, actions, demo, telegramMilestones }: {
  order: Order; source: InboxSource; initial: "order" | "payment"; close: () => void; products: Product[];
  origin: string; delivery: DeliveryRecord | null; token: string; events: InboxEvent[]; archived: boolean;
  actions: OrderSheetActions; demo?: boolean; telegramMilestones?: boolean;
}) {
  const [view, show] = useState<View>(initial);
  const [confirm, setConfirm] = useState<Confirm>();
  const [message, report] = useState("");
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const phone = (order.client_phone || "").replace(/[^+\d]/g, "");
  const cash = order.payment_provider === "cash" || /налич|при получении/i.test(order.payment_method || "");
  const paid = order.payment_status === "paid";
  const chargeCash = order.order_code.startsWith("PWA-") && order.payment_provider === "cash" && !paid && order.status !== "cancelled";
  const canManage = Boolean(token || demo);
  const isInvoice = order.source === "invoice";
  const invoice = isInvoice ? origin + "/pay/" + encodeURIComponent(order.order_code) : "";
  const requiresReview = order.payment_status === "pending_review";
  const hasDelivery = ["Доставка курьером", "Яндекс Доставка"].includes(order.delivery_method || "");
  const items = Array.isArray(order.items) ? order.items : [];
  const subtotal = items.reduce((sum, item) => sum + (Number(item.price) || 0) * (Number(item.quantity) || 0), 0);
  const fee = Math.max(0, order.delivery_fee || 0);
  const amounts = order as Order & { bonus_spent?: number; bonus_earned?: number };
  const bonus = Math.max(0, Number(amounts.bonus_spent) || 0);
  const discount = Math.max(0, subtotal + fee - order.total_price - bonus);
  const accept = order.status === "new" && (paid || cash);
  const title = { order: order.order_code, payment: "Оплата", delivery: "Доставка", more: "Ещё", history: "История заказа" }[view];

  function navigate(next: View) {
    report("");
    setConfirm(undefined);
    show(next);
  }

  async function run(operation: () => Promise<boolean>, after?: () => void) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    report("");
    try {
      if (!(await operation())) throw Error();
      setConfirm(undefined);
      report("Изменения сохранены");
      after?.();
    } catch { report("Не удалось выполнить действие. Проверьте состояние заказа."); }
    finally { lock.current = false; setBusy(false); }
  }

  const change = (status: OrderStatus) => () => actions.status(order.id, status);
  const pay = () => actions.pay(order.id);
  function dangerous(title: string, action: () => Promise<boolean>) {
    report("");
    setConfirm({ title, action });
  }
  async function copy(value: string) {
    try { await navigator.clipboard.writeText(value); report("Ссылка скопирована"); }
    catch { report("Не удалось скопировать ссылку."); }
  }

  const summary = view === "order";
  const footer = confirm ? <>
    <button type="button" className="inbox-soft-button" disabled={busy} onClick={() => setConfirm(undefined)}>Назад</button>
    <PrimaryButton disabled={busy} onClick={() => void run(confirm.action)}>Подтвердить</PrimaryButton>
  </> : summary ? <>
    <button type="button" className="inbox-soft-button" onClick={() => navigate("more")}><Ellipsis size={18} />Ещё</button>
    {requiresReview ? <PrimaryButton onClick={() => navigate("payment")}>Проверить оплату</PrimaryButton> :
      accept && canManage ? <PrimaryButton disabled={busy} onClick={() => void run(change("in_progress"))}>Принять заказ</PrimaryButton> :
        order.status === "in_progress" && canManage ? <PrimaryButton disabled={busy} onClick={() => void run(change("done"))}>Завершить заказ</PrimaryButton> : null}
  </> : view === "payment" && canManage && !paid && (order.receipt_url || chargeCash || demo) ? (
    <PrimaryButton disabled={busy} onClick={() => dangerous(chargeCash && !order.receipt_url
      ? "Подтвердить получение наличных " + formatKZT(order.total_price) + "?" : "Подтвердить оплату заказа?", pay)}>
      {chargeCash && !order.receipt_url ? "Подтвердить наличные" : "Подтвердить оплату"}
    </PrimaryButton>
  ) : null;

  return <InboxOverlay title={title} subtitle={source.name + " · " + timeLabel(order.created_at)} close={close}
    busy={busy} footer={footer} back={view !== "order" && !confirm ? () => navigate("order") : undefined}>
    {message && <p role="status" className="inbox-message">{message}</p>}
    {confirm ? <p className="inbox-soft">{confirm.title}</p> : <>
      {summary && <>
        <p className="inbox-summary"><b>{statusNames[order.status]}</b><span className={paid ? "inbox-paid" : "inbox-muted"}>{payName(order)}</span></p>
        <div className="inbox-soft">
          <strong>{order.client_name || "Покупатель не указан"}</strong>
          {phone && <p><a href={`tel:${phone}`}>{order.client_phone}</a></p>}
          {order.delivery_method && <p>{order.delivery_method}</p>}
          {order.delivery_address && <p className="inbox-muted">{order.delivery_address}</p>}
          {order.comment && <p className="inbox-muted">{order.comment}</p>}
        </div>
        {items.length > 0 && <section className="inbox-item-list"><h3>Состав заказа</h3>
          {items.map((item, index) => {
            const extra = item as typeof item & { values?: unknown; image_url?: string; imageUrl?: string; product_id?: string };
            const image = extra.image_url || extra.imageUrl || products.find(product => product.id === (item.productId || extra.product_id))?.image_url;
            const variants = Array.isArray(extra.values) ? extra.values.filter(value => typeof value === "string").join(" · ") : "";
            return <div className="inbox-row inbox-order-item" key={index}>
              <span className="inbox-asset">{image ? <img src={image} alt="" loading="lazy" /> : <Package size={18} />}</span>
              <span className="inbox-grow"><strong>{item.name}</strong>
                {variants && <span className="inbox-muted inbox-block">{variants}</span>}
                <span className="inbox-muted inbox-block">{item.quantity} шт.</span>
              </span><strong>{formatKZT(Number(item.price) * Number(item.quantity))}</strong>
            </div>;
          })}
        </section>}
        <dl className="inbox-totals">
          {items.length > 0 && <div><dt>Товары</dt><dd>{formatKZT(subtotal)}</dd></div>}
          {order.delivery_method && <div><dt>Доставка</dt><dd>{formatKZT(fee)}</dd></div>}
          {discount > 0 && <div><dt>Скидки</dt><dd>−{formatKZT(discount)}</dd></div>}
          {bonus > 0 && <div><dt>Списано бонусов</dt><dd>−{formatKZT(bonus)}</dd></div>}
          {Number(amounts.bonus_earned) > 0 && <div><dt>Кэшбэк</dt><dd>+{formatKZT(Number(amounts.bonus_earned))}</dd></div>}
          <div className="inbox-grand-total"><dt>Итого</dt><dd>{formatKZT(order.total_price)}</dd></div>
        </dl>
        <button type="button" className="inbox-soft inbox-row inbox-wide" onClick={() => navigate("payment")}>
          <span className="inbox-grow"><b>Оплата</b><span className="inbox-muted inbox-block">{order.payment_method || "Уточнить"} · {payName(order)}</span></span><ChevronRight size={17} />
        </button>
        {telegramMilestones && token && order.status === "in_progress" && <div className="inbox-soft">
          <strong>Подготовка заказа</strong>
          <div className="flex flex-wrap gap-2">
            {([["preparing", "Готовится"], ["ready", "Готов к выдаче"]] as const).map(([event, label]) =>
              <button key={event} type="button" className="inbox-soft-button" disabled={busy}
                onClick={() => void run(async () => (await fetch("/api/dashboard/inbox", {
                  method: "POST", headers: { "content-type": "application/json", authorization: "Bearer " + token,
                    "x-tiyin-business": order.business_id },
                  body: JSON.stringify({ action: "telegramMilestone", orderId: order.id, event }),
                })).ok)}>{label}</button>)}
          </div>
        </div>}
        {hasDelivery && <button type="button" className="inbox-soft inbox-row inbox-wide" onClick={() => navigate("delivery")}>
          <span className="inbox-grow"><b>{order.delivery_method === "Яндекс Доставка" ? "Доставка" : "Курьер"}</b>
            <span className="inbox-muted inbox-block">{delivery?.courier_name || "Назначение и статус доставки"}</span></span>
          <ChevronRight size={17} />
        </button>}
      </>}
      {view === "payment" && <>
        <div className="inbox-soft"><b>{order.payment_method || "Способ оплаты не указан"}</b><p>{payName(order)}</p><strong>{formatKZT(order.total_price)}</strong></div>
        {order.receipt_url && <>
          {/\.pdf(?:$|\?)/i.test(order.receipt_url) ?
            <a className="inbox-soft-button" href={order.receipt_url} target="_blank" rel="noreferrer">Открыть PDF-чек</a> :
            <a href={order.receipt_url} target="_blank" rel="noreferrer"><img className="inbox-receipt" src={order.receipt_url} alt={`Чек ${order.order_code}`} /></a>}
          <a className="inbox-soft-button" href={order.receipt_url} target="_blank" download rel="noreferrer">Сохранить чек</a>
        </>}
        {invoice && <a className="inbox-soft-button" href={invoice} target="_blank" rel="noreferrer">Открыть счёт</a>}
      </>}
      {view === "delivery" && <OrderDeliveryControl order={order} delivery={delivery} accessToken={token}
        onDeliveryUpdated={updated => actions.delivery(order.id, updated)} />}
      {view === "more" && <div className="inbox-menu">
        {phone && <>
          <a href={`https://wa.me/${phone.replace(/\D/g, "")}`} target="_blank" rel="noreferrer">Написать покупателю</a>
          <a href={`tel:${phone}`}>Позвонить</a>
        </>}
        {invoice && <button type="button" onClick={() => void copy(invoice)}>Скопировать ссылку на счёт</button>}
        <button type="button" onClick={() => navigate("history")}>История заказа</button>
        {canManage && <>
          {Object.entries(statusNames).filter(([key]) => key !== order.status).map(([key, label]) => (
            <button type="button" key={key} disabled={busy} onClick={() => key === "cancelled"
              ? dangerous("Отменить заказ " + order.order_code + "?", change("cancelled"))
              : void run(change(key as OrderStatus))}>{key === "cancelled" ? "Отменить заказ" : "Статус: " + label}</button>
          ))}
          {isInvoice && !paid && <button type="button" onClick={() => dangerous("Удалить неоплаченный счёт?",
            async () => {
              const removed = await actions.removeInvoice(order.id, order.order_code);
              if (removed) close();
              return removed;
            })}>Удалить счёт</button>}
        </>}
        <button type="button" disabled={busy} onClick={() => void run(() => actions.archive(order.id, !archived))}>
          {archived ? "Вернуть из архива" : "Архивировать"}
        </button>
        {token && <OrderRecoveryControls orderId={order.id} accessToken={token} />}
      </div>}
      {view === "history" && <ul className="inbox-history">
        {events.map(event => <li key={event.key}><strong>{eventNames[event.kind] || "Событие заказа"}</strong><span className="inbox-muted">{timeLabel(event.at)}</span></li>)}
        <li><strong>{isInvoice ? "Счёт создан" : "Заказ создан"}</strong><span className="inbox-muted">{timeLabel(order.created_at)}</span></li>
      </ul>}
    </>}
  </InboxOverlay>;
}
