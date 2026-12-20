"use client";

import { useState } from "react";
import {
  Truck,
  Loader2,
  ExternalLink,
  CheckCircle2,
  XCircle,
  Bike,
  Sparkles,
  ChevronDown,
} from "lucide-react";
import { DeliveryRecord, Order } from "@/lib/types";
import { formatKZT } from "@/lib/format";

interface RankedCandidateUI {
  courier: {
    id: string;
    name: string;
    phone: string;
    transport_type: string;
    work_zone: string;
  };
  isOnline: boolean;
  activeOrdersCount: number;
  distanceToStoreKm: number | null;
  reasons: string[];
}

interface OrderDeliveryControlProps {
  order: Order;
  delivery?: DeliveryRecord | null;
  accessToken: string;
  onDeliveryUpdated: (delivery: DeliveryRecord) => void;
}

export function OrderDeliveryControl({
  order,
  delivery,
  accessToken,
  onDeliveryUpdated,
}: OrderDeliveryControlProps) {
  const [pickerOpen, setPickerOpen] = useState(false);
  const [loadingCandidates, setLoadingCandidates] = useState(false);
  const [candidates, setCandidates] = useState<RankedCandidateUI[]>([]);
  const [assigning, setAssigning] = useState(false);
  const [quotingYandex, setQuotingYandex] = useState(false);
  const [yandexQuote, setYandexQuote] = useState<{ providerPrice: number } | null>(null);
  const [dispatchingYandex, setDispatchingYandex] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [error, setError] = useState("");

  const yandexOnly = order.order_code?.startsWith("PWA-") && order.delivery_method === "Яндекс Доставка";
  if (!yandexOnly && order.delivery_method !== "Доставка курьером") return null;

  const isActive = delivery && !["cancelled", "failed"].includes(delivery.status);

  const openCourierPicker = async () => {
    const nextOpen = !pickerOpen;
    setPickerOpen(nextOpen);
    setError("");
    setYandexQuote(null);
    if (yandexOnly || !nextOpen || !accessToken) return;

    setLoadingCandidates(true);
    try {
      const res = await fetch("/api/dashboard/couriers", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({
          action: "rank_for_order",
          orderId: order.id,
        }),
      });
      const json = await res.json();
      if (res.ok && Array.isArray(json.candidates)) {
        setCandidates(json.candidates);
      }
    } catch {
      // ignore
    } finally {
      setLoadingCandidates(false);
    }
  };

  const handleAssignOwnCourier = async (courierId?: string, autoPick = false) => {
    setAssigning(true);
    setError("");
    try {
      const res = await fetch("/api/dashboard/couriers", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({
          action: "assign_order",
          orderId: order.id,
          courierId,
          autoPick,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error || "Не удалось назначить курьера.");
        return;
      }
      setPickerOpen(false);
      if (json.delivery) onDeliveryUpdated(json.delivery);
    } catch {
      setError("Ошибка сети при назначении курьера.");
    } finally {
      setAssigning(false);
    }
  };

  const handleYandexQuote = async () => {
    setQuotingYandex(true);
    setError("");
    try {
      const res = await fetch("/api/delivery/quote", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({ orderId: order.id }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error || "Не удалось рассчитать Яндекс Доставку.");
        return;
      }
      setYandexQuote(json.quote);
    } catch {
      setError("Ошибка сети при расчёте.");
    } finally {
      setQuotingYandex(false);
    }
  };

  const handleYandexDispatch = async () => {
    if (!yandexQuote) return;
    setDispatchingYandex(true);
    setError("");
    try {
      const res = await fetch("/api/delivery/dispatch", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({
          orderId: order.id,
          confirmedPrice: yandexQuote.providerPrice,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error || "Не удалось вызвать курьера Яндекс.");
        return;
      }
      setYandexQuote(null);
      setPickerOpen(false);
      if (json.delivery) onDeliveryUpdated(json.delivery);
    } catch {
      setError("Ошибка сети.");
    } finally {
      setDispatchingYandex(false);
    }
  };

  const handleCancel = async () => {
    if (!delivery) return;
    setCancelling(true);
    setError("");
    try {
      const res = await fetch("/api/delivery/cancel", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({ deliveryId: delivery.id }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error || "Не удалось отменить доставку.");
        return;
      }
      if (json.delivery) onDeliveryUpdated(json.delivery);
    } catch {
      setError("Ошибка сети.");
    } finally {
      setCancelling(false);
    }
  };

  const getCompactGreenBadge = (d: DeliveryRecord) => {
    const who = d.courier_name ? ` · ${d.courier_name}` : "";
    const status = String(d.status || "");
    if (status === "delivered") {
      return {
        text: `✅ Отдал заказ${who}`,
        cls: "bg-emerald-100 text-emerald-800 border-emerald-200",
      };
    }
    if (status === "arrived") {
      return {
        text: `🟢 Курьер на месте${who}`,
        cls: "bg-emerald-50 text-emerald-700 border-emerald-200",
      };
    }
    if (status === "picked_up") {
      return {
        text: `🟢 Курьер забрал, в пути${who}`,
        cls: "bg-emerald-50 text-emerald-700 border-emerald-200",
      };
    }
    if (status === "courier_found") {
      return {
        text: `🟢 Курьер принял${who}`,
        cls: "bg-emerald-50 text-emerald-700 border-emerald-200",
      };
    }
    if (d.courier_name) {
      return {
        text: `🟢 Назначен курьер${who}`,
        cls: "bg-emerald-50/80 text-emerald-700 border-emerald-200/80",
      };
    }
    return {
      text: `🟢 В обработке`,
      cls: "bg-emerald-50/80 text-emerald-700 border-emerald-200/80",
    };
  };

  return (
    <div className="pt-2.5 border-t border-slate-100 space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        {isActive && delivery ? (
          <>
            {(() => {
              const badge = getCompactGreenBadge(delivery);
              return (
                <span
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border text-xs font-bold ${badge.cls}`}
                >
                  {badge.text}
                </span>
              );
            })()}

            {delivery.tracking_url && (
              <a
                href={delivery.tracking_url}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full bg-slate-100 hover:bg-slate-200 text-[11px] font-semibold text-neutral-800 transition"
              >
                <span>Карта</span>
                <ExternalLink className="w-3 h-3" />
              </a>
            )}

            {["queued", "request_sent", "courier_found"].includes(delivery.status) && (
              <button
                type="button"
                disabled={cancelling}
                onClick={handleCancel}
                title="Отменить назначение"
                className="p-1.5 rounded-full text-slate-400 hover:text-red-600 hover:bg-red-50 transition"
              >
                <XCircle className="w-4 h-4" />
              </button>
            )}
          </>
        ) : (
          <button
            type="button"
            onClick={openCourierPicker}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full ui-primary  text-xs font-bold shadow-xs transition"
          >
            <Bike className="w-3.5 h-3.5 text-emerald-400" />
            <span>Назначить курьера</span>
            <ChevronDown className="w-3.5 h-3.5 opacity-75" />
          </button>
        )}
      </div>

      {pickerOpen && !isActive && (
        <div className="rounded-2xl bg-slate-50 border border-slate-200/90 p-3 space-y-2.5">
          {yandexOnly ? null : loadingCandidates ? (
            <div className="flex items-center gap-2 text-xs text-slate-500 py-1">
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              <span>Подбираем свободного курьера...</span>
            </div>
          ) : candidates.length > 0 ? (
            <div className="space-y-1.5">
              <button
                type="button"
                disabled={assigning}
                onClick={() => handleAssignOwnCourier(undefined, true)}
                className="w-full py-2 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center justify-center gap-1.5 transition disabled:opacity-50"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>
                  {assigning
                    ? "Назначаем..."
                    : `Автовыбор оптимального (${candidates[0].courier.name})`}
                </span>
              </button>

              <div className="space-y-1">
                {candidates.map((cand) => (
                  <button
                    key={cand.courier.id}
                    type="button"
                    disabled={assigning}
                    onClick={() => handleAssignOwnCourier(cand.courier.id, false)}
                    className="w-full px-3 py-2 rounded-xl bg-white hover:bg-emerald-50/60 border border-slate-200/80 flex items-center justify-between gap-2 text-left transition"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-neutral-950 flex items-center gap-1.5">
                        <span
                          className={`w-2 h-2 rounded-full ${
                            cand.isOnline ? "bg-emerald-500" : "bg-slate-300"
                          }`}
                        />
                        <span className="truncate">{cand.courier.name}</span>
                      </div>
                      <div className="text-[10.5px] text-slate-500 truncate">
                        {cand.reasons.join(" · ")}
                      </div>
                    </div>
                    <span className="text-[11px] font-bold text-emerald-700 shrink-0">
                      Выбрать
                    </span>
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="text-[11px] text-slate-500">
              Свои курьеры ещё не добавлены (добавить можно в «Настройки → Доставка → Мои курьеры»).
            </div>
          )}

          <div className="pt-2 border-t border-slate-200/80">
            {yandexQuote ? (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-bold text-neutral-900">
                  Яндекс: {formatKZT(yandexQuote.providerPrice)}
                </span>
                <button
                  type="button"
                  disabled={dispatchingYandex}
                  onClick={handleYandexDispatch}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-xs font-bold"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>{dispatchingYandex ? "..." : "Вызвать Яндекс"}</span>
                </button>
              </div>
            ) : (
              <button
                type="button"
                disabled={quotingYandex}
                onClick={handleYandexQuote}
                className="inline-flex items-center gap-1.5 text-[11px] font-bold text-amber-700 hover:text-amber-800"
              >
                <Truck className="w-3.5 h-3.5" />
                <span>
                  {quotingYandex
                    ? "Считаем тариф Яндекса..."
                    : "Вызвать курьера Яндекс (по тарифу API)"}
                </span>
              </button>
            )}
          </div>
        </div>
      )}

      {error && (
        <div className="text-[11px] text-red-700 bg-red-50 border border-red-200 rounded-xl px-3 py-1.5">
          {error}
        </div>
      )}
    </div>
  );
}
