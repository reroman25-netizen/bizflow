"use client";

import { useEffect, useState, useCallback } from "react";
import { MapPin, Phone, MessageCircle, Navigation } from "lucide-react";

interface EmbeddedTrackingInfo {
  orderNumber: string;
  provider: "tiyin" | "yandex";
  step: 1 | 2 | 3 | 4;
  statusLabel: string;
  statusSubtitle: string;
  isCancelled: boolean;
  etaMinutes: number | null;
  yandexTrackingUrl: string | null;
  client: {
    address: string;
  };
  courier: {
    name: string;
    phone: string;
    vehicleType: string;
  } | null;
}

const STEPS = [
  { num: 1, label: "Принят" },
  { num: 2, label: "Курьер" },
  { num: 3, label: "В пути" },
  { num: 4, label: "Доставлен" },
] as const;

function cleanPhoneWa(phone: string): string {
  const digits = (phone || "").replace(/\D/g, "");
  if (digits.length === 11 && digits.startsWith("87")) return "7" + digits.slice(1);
  return digits;
}

export function LiveTrackingEmbed({
  trackCode,
  shop,
  fallbackAddress,
  brandColor = "#0071E3",
  onOpenFullTracking,
}: {
  trackCode: string;
  shop: string;
  fallbackAddress?: string;
  brandColor?: string;
  onOpenFullTracking?: (code: string) => void;
}) {
  const [info, setInfo] = useState<EmbeddedTrackingInfo | null>(null);

  const fetchLive = useCallback(async () => {
    if (!trackCode) return;
    try {
      const res = await fetch(`/api/track/${encodeURIComponent(trackCode)}?shop=${encodeURIComponent(shop)}`, {
        cache: "no-store",
      });
      const json = await res.json();
      if (res.ok && json?.ok && json.tracking) {
        setInfo(json.tracking as EmbeddedTrackingInfo);
      }
    } catch {
      // ignore transient errors
    }
  }, [trackCode, shop]);

  useEffect(() => {
    fetchLive();
  }, [fetchLive]);

  useEffect(() => {
    if (!trackCode || info?.step === 4 || info?.isCancelled) return;
    const t = window.setInterval(fetchLive, 8000);
    return () => window.clearInterval(t);
  }, [trackCode, info?.step, info?.isCancelled, fetchLive]);

  if (!trackCode) return null;

  const step = info?.step ?? 1;
  const label = info?.statusLabel || "Заказ принят · Подбираем курьера";
  const subtitle =
    info?.statusSubtitle || "Как только курьер примет заказ, здесь появится его маршрут";
  const eta = info?.etaMinutes;
  const address = info?.client?.address || fallbackAddress || "";
  const trackHref = `/track/${encodeURIComponent(trackCode)}?shop=${encodeURIComponent(shop)}`;

  return (
    <div className="rounded-2xl bg-[#111115] text-white p-4 space-y-3.5 text-left shadow-lg border border-white/10">
      <div className="flex items-start justify-between gap-2.5">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 mb-1">
            <span className="relative flex h-2 w-2">
              {step < 4 && !info?.isCancelled && (
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
              )}
              <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-400" />
            </span>
            <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-400">
              {info?.provider === "yandex" ? "Яндекс Доставка" : "Живое отслеживание"}
            </span>
          </div>
          <div className="text-sm font-extrabold leading-snug">{label}</div>
          <div className="text-[11px] text-zinc-400 mt-0.5 leading-relaxed">{subtitle}</div>
        </div>

        {eta && step < 4 && !info?.isCancelled && (
          <div className="px-2.5 py-1.5 rounded-xl bg-white/10 text-center shrink-0">
            <div className="text-xs font-extrabold leading-none">~{eta}</div>
            <div className="text-[9px] text-zinc-400 mt-0.5">мин</div>
          </div>
        )}
      </div>

      {!info?.isCancelled && (
        <div className="space-y-1.5">
          <div className="grid grid-cols-4 gap-1.5">
            {STEPS.map((s) => {
              const active = step >= s.num;
              const current = step === s.num && step < 4;
              return (
                <div
                  key={s.num}
                  className={`h-1.5 rounded-full transition-all ${
                    active
                      ? current
                        ? "bg-blue-500 animate-pulse"
                        : "bg-emerald-500"
                      : "bg-zinc-800"
                  }`}
                />
              );
            })}
          </div>
          <div className="grid grid-cols-4 gap-1 text-[10px]">
            {STEPS.map((s) => (
              <div
                key={s.num}
                className={`truncate ${
                  step >= s.num ? "text-white font-semibold" : "text-zinc-500"
                }`}
              >
                {s.label}
              </div>
            ))}
          </div>
        </div>
      )}

      {info?.courier && step >= 2 && (
        <div className="rounded-xl bg-white/[0.06] border border-white/10 px-3 py-2.5 flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="text-xs font-bold text-white truncate">{info.courier.name}</div>
            <div className="text-[10.5px] text-zinc-400">Курьер на заказе</div>
          </div>
          {info.courier.phone && (
            <div className="flex items-center gap-1.5 shrink-0">
              <a
                href={`tel:${info.courier.phone}`}
                className="w-8 h-8 rounded-lg bg-emerald-500/20 text-emerald-400 flex items-center justify-center"
                title="Позвонить курьеру"
              >
                <Phone className="w-3.5 h-3.5" />
              </a>
              <a
                href={`https://wa.me/${cleanPhoneWa(info.courier.phone)}`}
                target="_blank"
                rel="noreferrer"
                className="w-8 h-8 rounded-lg bg-blue-500/20 text-blue-400 flex items-center justify-center"
                title="Написать курьеру в WhatsApp"
              >
                <MessageCircle className="w-3.5 h-3.5" />
              </a>
            </div>
          )}
        </div>
      )}

      {address && (
        <div className="flex items-start gap-1.5 text-[11px] text-zinc-300">
          <MapPin className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5" />
          <span className="line-clamp-2">{address}</span>
        </div>
      )}

      {onOpenFullTracking ? (
        <button
          type="button"
          onClick={() => onOpenFullTracking(trackCode)}
          style={{ backgroundColor: brandColor }}
          className="w-full py-3 px-4 rounded-xl text-white font-bold text-xs flex items-center justify-center gap-2 shadow-sm hover:opacity-95 transition"
        >
          <Navigation className="w-3.5 h-3.5" />
          <span>Отследить доставку на карте</span>
        </button>
      ) : (
        <a
          href={trackHref}
          style={{ backgroundColor: brandColor }}
          className="w-full py-3 px-4 rounded-xl text-white font-bold text-xs flex items-center justify-center gap-2 shadow-sm hover:opacity-95 transition"
        >
          <Navigation className="w-3.5 h-3.5" />
          <span>Отследить доставку на карте</span>
        </a>
      )}
    </div>
  );
}
