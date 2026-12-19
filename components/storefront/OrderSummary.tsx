import { formatDate, formatKZT } from "@/lib/format";
const CLIENT_ORDER_STATUS: Record<
  string,
  { label: string; className: string }
> = {
  new: { label: "Принят", className: "bg-blue-50 text-blue-700" },
  in_progress: { label: "В работе", className: "bg-amber-50 text-amber-800" },
  done: { label: "Выполнен", className: "bg-emerald-50 text-emerald-700" },
  cancelled: { label: "Отменён", className: "bg-slate-100 text-slate-500" },
};

export const CLIENT_DELIVERY_STATUS: Record<string, string> = {
  queued: "Заявка на курьера в очереди",
  estimating: "Подбираем тариф доставки",
  request_sent: "Отправляем заявку курьеру",
  ready_for_approval: "Подтверждаем доставку",
  searching_courier: "Ищем свободного курьера",
  courier_found: "Курьер назначен и едет в магазин",
  picked_up: "Курьер забрал заказ и едет к вам",
  delivered: "Заказ доставлен курьером",
  cancelled: "Доставка отменена",
  failed: "Не удалось назначить курьера",
  needs_attention: "Уточняем детали доставки",
};

export function OrderSummary({
  ord,
}: {
  ord: {
    order_code: string;
    status: string;
    payment_method: string;
    payment_status?: string;
    created_at: string;
    total_price: number;
    items: { name: string; quantity: string | number }[];
  };
}) {
  const st = CLIENT_ORDER_STATUS[ord.status] || CLIENT_ORDER_STATUS.new;
  return (
    <>
      {" "}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="font-bold text-sm text-neutral-950">
            {ord.order_code}
          </span>
          <span
            className={`px-2 py-0.5 rounded-md text-[10px] font-bold ${st.className}`}
          >
            {st.label}
          </span>
          {ord.payment_status === "paid" && (
            <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-emerald-50 text-emerald-700">
              Оплачено
            </span>
          )}
          {ord.payment_status === "pending_review" && (
            <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-amber-50 text-amber-800">
              Чек на проверке
            </span>
          )}
        </div>
        <span className="text-[11px] text-slate-400">
          {formatDate(ord.created_at)}
        </span>
      </div>
      <div className="text-xs text-slate-600">
        {Array.isArray(ord.items)
          ? ord.items.map((i) => `${i.name} ×${i.quantity}`).join(", ")
          : ""}
      </div>
      <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100">
        <div className="text-xs text-slate-500">{ord.payment_method}</div>
        <div className="font-extrabold text-sm text-neutral-950">
          {formatKZT(ord.total_price)}
        </div>
      </div>
    </>
  );
}
