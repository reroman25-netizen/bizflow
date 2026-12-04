"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";

interface TrackingData {
  code: string;
  orderNumber: string;
  provider: "tiyin" | "yandex";
  status: string;
  step: 1 | 2 | 3 | 4;
  statusLabel: string;
  statusSubtitle: string;
  isCancelled: boolean;
  etaMinutes: number | null;
  updatedAt: string;
  yandexTrackingUrl: string | null;
  proofPhotoUrl: string | null;
  customerRating: number | null;
  store: {
    name: string;
    city: string;
    slug: string;
    phone: string;
    logoUrl: string | null;
    address: string;
    lat: number;
    lng: number;
  };
  client: {
    address: string;
    comment: string;
    lat: number | null;
    lng: number | null;
  };
  courier: {
    name: string;
    phone: string;
    vehicleType: string;
    lat: number | null;
    lng: number | null;
    isEstimated?: boolean;
  } | null;
  order: {
    total: number;
    items: Array<{ name: string; qty: number; price: number }>;
  };
}

interface LeafletLike {
  map: (el: HTMLElement, opts?: Record<string, unknown>) => LeafletMapLike;
  tileLayer: (url: string, opts?: Record<string, unknown>) => { addTo: (m: LeafletMapLike) => unknown };
  divIcon: (opts: Record<string, unknown>) => unknown;
  marker: (coords: [number, number], opts?: Record<string, unknown>) => { addTo: (m: LeafletMapLike) => unknown };
  polyline: (coords: [number, number][], opts?: Record<string, unknown>) => { addTo: (m: LeafletMapLike) => unknown };
  latLngBounds: (coords: [number, number][]) => unknown;
}

interface LeafletMapLike {
  remove: () => void;
  fitBounds: (bounds: unknown, opts?: Record<string, unknown>) => void;
  setView: (coords: [number, number], zoom: number) => void;
}

declare global {
  interface Window {
    L?: LeafletLike;
  }
}

const STEPS = [
  { num: 1, label: "Принят" },
  { num: 2, label: "Курьер" },
  { num: 3, label: "В пути" },
  { num: 4, label: "Доставлен" },
] as const;

function vehicleMeta(type: string): { icon: string; label: string } {
  const t = (type || "").toLowerCase();
  if (t.includes("moto") || t.includes("moped") || t.includes("scooter")) {
    return { icon: "🛵", label: "Мопед" };
  }
  if (t.includes("bike") || t.includes("velo")) {
    return { icon: "🚲", label: "Велосипед" };
  }
  if (t.includes("walk") || t.includes("foot") || t.includes("pedestrian")) {
    return { icon: "🚶", label: "Пеший курьер" };
  }
  return { icon: "🚗", label: "Автокурьер" };
}

function cleanPhoneForWa(phone: string): string {
  const digits = (phone || "").replace(/\D/g, "");
  if (digits.length === 11 && digits.startsWith("87")) return "7" + digits.slice(1);
  return digits;
}

function formatTenge(amount: number): string {
  return new Intl.NumberFormat("ru-RU").format(Math.round(amount)) + " ₸";
}

export function LiveTrackingView({
  code,
  onClose,
}: {
  code: string;
  onClose?: () => void;
}) {
  const [data, setData] = useState<TrackingData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [theme, setTheme] = useState<"dark" | "light">("dark");
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [photoModalOpen, setPhotoModalOpen] = useState(false);
  const [leafletReady, setLeafletReady] = useState(false);

  const [selectedRating, setSelectedRating] = useState<number>(0);
  const [reviewComment, setReviewComment] = useState("");
  const [ratingSubmitted, setRatingSubmitted] = useState(false);
  const [submittingRating, setSubmittingRating] = useState(false);

  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapInstanceRef = useRef<LeafletMapLike | null>(null);

  const fetchTracking = useCallback(async () => {
    if (!code) return;
    try {
      const res = await fetch(`/api/track/${encodeURIComponent(code)}`, { cache: "no-store" });
      const json = await res.json();
      if (!res.ok || !json?.ok) {
        setError(json?.error || "Заказ не найден");
        setData(null);
      } else {
        setData(json.tracking as TrackingData);
        setError(null);
        if (json.tracking?.customerRating) {
          setSelectedRating(json.tracking.customerRating);
          setRatingSubmitted(true);
        }
      }
    } catch {
      setError("Не удалось загрузить данные доставки");
    } finally {
      setLoading(false);
    }
  }, [code]);

  useEffect(() => {
    setLoading(true);
    setData(null);
    setError(null);
    fetchTracking();
  }, [fetchTracking]);

  useEffect(() => {
    if (!data || data.step === 4 || data.isCancelled) return;
    const timer = setInterval(fetchTracking, 8000);
    return () => clearInterval(timer);
  }, [data, fetchTracking]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    if (window.L) {
      setLeafletReady(true);
      return;
    }

    if (!document.getElementById("tiyin-leaflet-css")) {
      const link = document.createElement("link");
      link.id = "tiyin-leaflet-css";
      link.rel = "stylesheet";
      link.href = "https://unpkg.com/leaflet@1.9.4/dist/leaflet.css";
      document.head.appendChild(link);
    }

    const existingScript = document.getElementById("tiyin-leaflet-js") as HTMLScriptElement | null;
    if (existingScript) {
      existingScript.addEventListener("load", () => setLeafletReady(true));
      return;
    }

    const script = document.createElement("script");
    script.id = "tiyin-leaflet-js";
    script.src = "https://unpkg.com/leaflet@1.9.4/dist/leaflet.js";
    script.async = true;
    script.onload = () => setLeafletReady(true);
    document.body.appendChild(script);
  }, []);

  useEffect(() => {
    if (!leafletReady || !window.L || !mapContainerRef.current || !data) return;
    const L = window.L;

    if (mapInstanceRef.current) {
      mapInstanceRef.current.remove();
      mapInstanceRef.current = null;
    }

    const map = L.map(mapContainerRef.current, {
      zoomControl: false,
      attributionControl: false,
    });
    mapInstanceRef.current = map;

    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
      className: theme === "dark" ? "tiyin-osm-dark-tiles" : "",
    }).addTo(map);

    const points: [number, number][] = [];
    const storePos: [number, number] = [data.store.lat, data.store.lng];
    points.push(storePos);

    const storeIcon = L.divIcon({
      className: "",
      html: `<div style="width:36px;height:36px;border-radius:12px;background:#111115;border:2.5px solid #ffffff;color:#fff;display:flex;align-items:center;justify-content:center;font-size:16px;box-shadow:0 6px 18px rgba(0,0,0,0.45);">🏪</div>`,
      iconSize: [36, 36],
      iconAnchor: [18, 18],
    });
    L.marker(storePos, { icon: storeIcon }).addTo(map);

    let clientPos: [number, number] | null = null;
    if (data.client.lat && data.client.lng) {
      clientPos = [data.client.lat, data.client.lng];
      points.push(clientPos);
      const clientIcon = L.divIcon({
        className: "",
        html: `<div style="width:36px;height:36px;border-radius:50%;background:#22C55E;border:3px solid #ffffff;color:#fff;display:flex;align-items:center;justify-content:center;font-size:15px;box-shadow:0 6px 18px rgba(34,197,94,0.5);">📍</div>`,
        iconSize: [36, 36],
        iconAnchor: [18, 18],
      });
      L.marker(clientPos, { icon: clientIcon }).addTo(map);
    }

    let courierPos: [number, number] | null = null;
    if (data.courier?.lat && data.courier?.lng && data.step >= 2 && data.step < 4) {
      courierPos = [data.courier.lat, data.courier.lng];
      points.push(courierPos);
      const vIcon = vehicleMeta(data.courier.vehicleType).icon;
      const courierIcon = L.divIcon({
        className: "",
        html: `<div style="width:44px;height:44px;border-radius:50%;background:#2563EB;border:3px solid #ffffff;color:#fff;display:flex;align-items:center;justify-content:center;font-size:20px;box-shadow:0 0 0 8px rgba(37,99,235,0.28),0 8px 20px rgba(0,0,0,0.45);">${vIcon}</div>`,
        iconSize: [44, 44],
        iconAnchor: [22, 22],
      });
      L.marker(courierPos, { icon: courierIcon }).addTo(map);
    }

    const routeCoords: [number, number][] = [];
    if (courierPos && clientPos) {
      routeCoords.push(storePos, courierPos, clientPos);
    } else if (clientPos) {
      routeCoords.push(storePos, clientPos);
    }
    if (routeCoords.length >= 2) {
      L.polyline(routeCoords, {
        color: "#3B82F6",
        weight: 4,
        opacity: 0.9,
        dashArray: "8, 8",
      }).addTo(map);
    }

    if (points.length >= 2) {
      map.fitBounds(L.latLngBounds(points), { padding: [55, 55], maxZoom: 15 });
    } else {
      map.setView(storePos, 14);
    }

    return () => {
      if (mapInstanceRef.current) {
        mapInstanceRef.current.remove();
        mapInstanceRef.current = null;
      }
    };
  }, [leafletReady, data, theme]);

  async function handleSubmitRating() {
    if (!selectedRating || !code || submittingRating) return;
    setSubmittingRating(true);
    try {
      await fetch(`/api/track/${encodeURIComponent(code)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ rating: selectedRating, comment: reviewComment }),
      });
      setRatingSubmitted(true);
    } finally {
      setSubmittingRating(false);
    }
  }

  const isDark = theme === "dark";
  const bgPage = isDark ? "bg-[#09090B] text-white" : "bg-[#F4F4F6] text-[#111115]";
  const bgCard = isDark ? "bg-[#121216] border-[#222229]" : "bg-white border-[#E5E7EB]";
  const bgSubtle = isDark ? "bg-[#1A1A21] border-[#272731]" : "bg-[#F8F9FA] border-[#E5E7EB]";
  const textMuted = isDark ? "text-zinc-400" : "text-zinc-500";

  const wrapperClass = onClose
    ? `fixed inset-0 z-[80] overflow-y-auto ${bgPage}`
    : `min-h-screen ${bgPage}`;

  if (loading) {
    return (
      <div className={`${wrapperClass} flex items-center justify-center p-6`}>
        <div className="flex flex-col items-center gap-3">
          <div className="w-10 h-10 rounded-full border-2 border-blue-500 border-t-transparent animate-spin" />
          <p className={`text-sm ${textMuted}`}>Загружаем маршрут доставки...</p>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              className="mt-2 px-4 py-2 rounded-xl bg-white/10 text-xs font-semibold"
            >
              Закрыть
            </button>
          )}
        </div>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className={`${wrapperClass} flex items-center justify-center p-6`}>
        <div className={`max-w-sm w-full rounded-3xl border p-6 text-center ${bgCard}`}>
          <div className="text-4xl mb-3">📦</div>
          <h1 className="text-lg font-semibold mb-1">Заказ не найден</h1>
          <p className={`text-sm mb-5 ${textMuted}`}>
            {error || "Проверьте ссылку отслеживания или свяжитесь с магазином."}
          </p>
          {onClose ? (
            <button
              type="button"
              onClick={onClose}
              className="w-full py-3 rounded-2xl bg-blue-600 text-white text-sm font-semibold"
            >
              Вернуться назад
            </button>
          ) : (
            <a
              href="https://tiyin.kz"
              className="inline-flex items-center justify-center w-full py-3 rounded-2xl bg-blue-600 text-white text-sm font-medium"
            >
              На главную TIYIN
            </a>
          )}
        </div>
      </div>
    );
  }

  const storeLink = data.store.slug ? `/${data.store.slug}` : "https://tiyin.kz";
  const vMeta = data.courier ? vehicleMeta(data.courier.vehicleType) : null;

  return (
    <div className={wrapperClass}>
      <style>{`
        .tiyin-osm-dark-tiles {
          filter: invert(100%) hue-rotate(180deg) brightness(92%) contrast(92%);
        }
      `}</style>

      <div className="min-h-screen flex flex-col max-w-md mx-auto relative">
        {/* Плавающая верхняя панель */}
        <div className="sticky top-3 z-30 px-3 pt-3 pointer-events-none">
          <div
            className={`pointer-events-auto flex items-center justify-between gap-2 px-3 py-2.5 rounded-2xl border backdrop-blur-md shadow-lg ${
              isDark
                ? "bg-[#121216]/90 border-white/10 text-white"
                : "bg-white/95 border-black/10 text-zinc-900"
            }`}
          >
            <div className="flex items-center gap-2.5 min-w-0">
              {onClose && (
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Назад"
                  className={`w-9 h-9 rounded-xl border flex items-center justify-center text-sm font-bold shrink-0 transition ${bgSubtle}`}
                >
                  ←
                </button>
              )}

              {data.store.logoUrl ? (
                <img
                  src={data.store.logoUrl}
                  alt={data.store.name}
                  className="w-8 h-8 rounded-xl object-cover shrink-0"
                />
              ) : (
                <div className="w-8 h-8 rounded-xl bg-blue-600 text-white flex items-center justify-center text-xs font-bold shrink-0">
                  {data.store.name.slice(0, 2).toUpperCase()}
                </div>
              )}

              <div className="min-w-0">
                <div className="text-xs font-semibold truncate">{data.store.name}</div>
                <div className={`text-[11px] truncate ${textMuted}`}>
                  Заказ №{data.orderNumber}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => setTheme(isDark ? "light" : "dark")}
                aria-label="Переключить тему"
                className={`w-9 h-9 rounded-xl border flex items-center justify-center text-sm transition ${bgSubtle}`}
              >
                {isDark ? "☀️" : "🌙"}
              </button>
              {onClose && (
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Закрыть трекинг"
                  className={`w-9 h-9 rounded-xl border flex items-center justify-center text-xs font-bold transition ${bgSubtle}`}
                >
                  ✕
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Верхняя часть: Живая карта */}
        <div
          className={`w-full relative -mt-14 transition-all duration-500 ${
            data.step === 4 ? "h-48" : "h-[46vh] min-h-[310px]"
          }`}
        >
          <div ref={mapContainerRef} className="w-full h-full z-0" />
          <div
            className={`absolute inset-x-0 bottom-0 h-14 pointer-events-none bg-gradient-to-t ${
              isDark ? "from-[#09090B]" : "from-[#F4F4F6]"
            } to-transparent`}
          />
        </div>

        {/* Нижняя карточка статуса */}
        <div
          className={`relative z-10 -mt-6 flex-1 rounded-t-[28px] border-t px-4 pt-3 pb-10 shadow-2xl ${bgCard}`}
        >
          <div className="w-10 h-1 rounded-full bg-zinc-500/30 mx-auto mb-4" />

          {/* Главный статус + ETA */}
          <div className="flex items-start justify-between gap-3 mb-4">
            <div>
              <div className="flex items-center gap-2 mb-1">
                <span className="relative flex h-2.5 w-2.5">
                  {data.step < 4 && !data.isCancelled && (
                    <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
                  )}
                  <span
                    className={`relative inline-flex rounded-full h-2.5 w-2.5 ${
                      data.isCancelled
                        ? "bg-red-500"
                        : data.step === 4
                        ? "bg-emerald-500"
                        : "bg-emerald-400"
                    }`}
                  />
                </span>
                <span className="text-[11px] font-medium uppercase tracking-wider text-emerald-400">
                  {data.provider === "yandex" ? "Яндекс Доставка" : "TIYIN Доставка"}
                </span>
              </div>
              <h1 className="text-xl font-bold leading-tight">{data.statusLabel}</h1>
              <p className={`text-xs mt-1 ${textMuted}`}>{data.statusSubtitle}</p>
            </div>

            {data.etaMinutes && data.step < 4 && !data.isCancelled && (
              <div className={`px-3 py-2 rounded-2xl border text-center shrink-0 ${bgSubtle}`}>
                <div className="text-base font-bold leading-none">~{data.etaMinutes}</div>
                <div className={`text-[10px] mt-0.5 ${textMuted}`}>мин</div>
              </div>
            )}
          </div>

          {/* 4-шаговый прогресс-бар */}
          {!data.isCancelled && (
            <div className="mb-5">
              <div className="grid grid-cols-4 gap-1.5 mb-2">
                {STEPS.map((s) => {
                  const active = data.step >= s.num;
                  const current = data.step === s.num && data.step < 4;
                  return (
                    <div
                      key={s.num}
                      className={`h-1.5 rounded-full transition-all ${
                        active
                          ? current
                            ? "bg-blue-500 animate-pulse"
                            : "bg-emerald-500"
                          : isDark
                          ? "bg-zinc-800"
                          : "bg-zinc-200"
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
                      data.step >= s.num
                        ? isDark
                          ? "text-white font-medium"
                          : "text-zinc-900 font-medium"
                        : textMuted
                    }`}
                  >
                    {s.label}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Карточка курьера TIYIN (если назначен) */}
          {data.provider === "tiyin" && data.courier && data.step >= 2 && (
            <div className={`rounded-2xl border p-3.5 mb-4 ${bgSubtle}`}>
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-11 h-11 rounded-2xl bg-blue-600/15 border border-blue-500/30 flex items-center justify-center text-xl shrink-0">
                    {vMeta?.icon || "🛵"}
                  </div>
                  <div className="min-w-0">
                    <div className="text-sm font-semibold truncate">{data.courier.name}</div>
                    <div className={`text-xs ${textMuted}`}>
                      {vMeta?.label} · TIYIN Курьер
                    </div>
                  </div>
                </div>

                {data.courier.phone && (
                  <div className="flex items-center gap-2 shrink-0">
                    <a
                      href={`tel:${data.courier.phone}`}
                      className="w-10 h-10 rounded-xl bg-emerald-500/15 text-emerald-400 border border-emerald-500/30 flex items-center justify-center text-base active:scale-95 transition"
                      title="Позвонить курьеру"
                    >
                      📞
                    </a>
                    <a
                      href={`https://wa.me/${cleanPhoneForWa(data.courier.phone)}`}
                      target="_blank"
                      rel="noreferrer"
                      className="w-10 h-10 rounded-xl bg-blue-500/15 text-blue-400 border border-blue-500/30 flex items-center justify-center text-base active:scale-95 transition"
                      title="Написать в WhatsApp"
                    >
                      💬
                    </a>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Блок Яндекс Доставки */}
          {data.provider === "yandex" && data.step < 4 && (
            <div className={`rounded-2xl border p-3.5 mb-4 ${bgSubtle}`}>
              <div className="flex items-center justify-between gap-3">
                <div>
                  <div className="text-sm font-semibold">Доставляет Яндекс Курьер</div>
                  <div className={`text-xs mt-0.5 ${textMuted}`}>
                    Точное положение доступно на карте Яндекса
                  </div>
                </div>
                {data.yandexTrackingUrl && (
                  <a
                    href={data.yandexTrackingUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="px-3.5 py-2 rounded-xl bg-[#FCE000] text-black text-xs font-semibold shrink-0 active:scale-95 transition"
                  >
                    Открыть карту
                  </a>
                )}
              </div>
            </div>
          )}

          {/* Экран после вручения: фотоподтверждение + оценка */}
          {data.step === 4 && (
            <div className="space-y-3 mb-4">
              {data.proofPhotoUrl && (
                <button
                  type="button"
                  onClick={() => setPhotoModalOpen(true)}
                  className={`w-full rounded-2xl border p-3 flex items-center justify-between text-left transition ${bgSubtle}`}
                >
                  <div className="flex items-center gap-3">
                    <img
                      src={data.proofPhotoUrl}
                      alt="Фото вручения"
                      className="w-12 h-12 rounded-xl object-cover"
                    />
                    <div>
                      <div className="text-sm font-semibold">Фото вручения</div>
                      <div className={`text-xs ${textMuted}`}>Нажмите, чтобы открыть</div>
                    </div>
                  </div>
                  <span className={`text-xs ${textMuted}`}>Открыть →</span>
                </button>
              )}

              <div className={`rounded-2xl border p-4 ${bgSubtle}`}>
                {ratingSubmitted ? (
                  <div className="text-center py-2">
                    <div className="text-2xl mb-1">🎉</div>
                    <div className="text-sm font-semibold">Спасибо за оценку!</div>
                    <div className={`text-xs mt-0.5 ${textMuted}`}>
                      Вы поставили {selectedRating} из 5
                    </div>
                  </div>
                ) : (
                  <>
                    <div className="text-sm font-semibold text-center mb-2">
                      Как прошла доставка?
                    </div>
                    <div className="flex items-center justify-center gap-2 mb-3">
                      {[1, 2, 3, 4, 5].map((star) => (
                        <button
                          key={star}
                          type="button"
                          onClick={() => setSelectedRating(star)}
                          className={`text-2xl transition-transform active:scale-90 ${
                            selectedRating >= star ? "opacity-100 scale-110" : "opacity-30"
                          }`}
                        >
                          ⭐
                        </button>
                      ))}
                    </div>
                    {selectedRating > 0 && (
                      <div className="space-y-2.5">
                        <input
                          type="text"
                          value={reviewComment}
                          onChange={(e) => setReviewComment(e.target.value)}
                          placeholder="Комментарий (необязательно)"
                          className={`w-full rounded-xl border px-3 py-2.5 text-xs outline-none ${
                            isDark
                              ? "bg-[#111115] border-zinc-800 text-white placeholder:text-zinc-500"
                              : "bg-white border-zinc-200 text-zinc-900 placeholder:text-zinc-400"
                          }`}
                        />
                        <button
                          type="button"
                          disabled={submittingRating}
                          onClick={handleSubmitRating}
                          className="w-full py-2.5 rounded-xl bg-emerald-500 text-black text-xs font-semibold active:scale-[0.99] transition disabled:opacity-60"
                        >
                          {submittingRating ? "Отправляем..." : "Отправить оценку"}
                        </button>
                      </div>
                    )}
                  </>
                )}
              </div>

              {onClose ? (
                <button
                  type="button"
                  onClick={onClose}
                  className="flex items-center justify-center w-full py-3 rounded-2xl bg-blue-600 text-white text-sm font-semibold active:scale-[0.99] transition"
                >
                  Вернуться назад
                </button>
              ) : (
                <a
                  href={storeLink}
                  className="flex items-center justify-center w-full py-3 rounded-2xl bg-blue-600 text-white text-sm font-semibold active:scale-[0.99] transition"
                >
                  Вернуться в магазин
                </a>
              )}
            </div>
          )}

          {/* Сворачиваемый блок «Детали заказа» */}
          <div className={`rounded-2xl border overflow-hidden ${bgSubtle}`}>
            <button
              type="button"
              onClick={() => setDetailsOpen((prev) => !prev)}
              className="w-full px-4 py-3.5 flex items-center justify-between text-left"
            >
              <div>
                <div className="text-sm font-semibold">Детали заказа</div>
                <div className={`text-xs truncate max-w-[230px] ${textMuted}`}>
                  {data.client.address}
                </div>
              </div>
              <span className={`text-xs transition-transform ${detailsOpen ? "rotate-180" : ""}`}>
                ▼
              </span>
            </button>

            {detailsOpen && (
              <div
                className={`px-4 pb-4 pt-1 border-t space-y-3 text-xs ${
                  isDark ? "border-zinc-800" : "border-zinc-200"
                }`}
              >
                <div>
                  <div className={textMuted}>Адрес доставки</div>
                  <div className="font-medium mt-0.5">{data.client.address}</div>
                  {data.client.comment && (
                    <div className={`mt-0.5 ${textMuted}`}>Комментарий: {data.client.comment}</div>
                  )}
                </div>

                {data.order.items.length > 0 && (
                  <div>
                    <div className={`${textMuted} mb-1.5`}>Состав заказа</div>
                    <div className="space-y-1.5">
                      {data.order.items.map((item, idx) => (
                        <div key={idx} className="flex items-center justify-between gap-2">
                          <span className="truncate">
                            {item.name} × {item.qty}
                          </span>
                          {item.price > 0 && (
                            <span className="font-medium shrink-0">
                              {formatTenge(item.price * item.qty)}
                            </span>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {data.order.total > 0 && (
                  <div
                    className={`flex items-center justify-between pt-2 border-t font-semibold text-sm ${
                      isDark ? "border-zinc-800" : "border-zinc-200"
                    }`}
                  >
                    <span>Итого</span>
                    <span>{formatTenge(data.order.total)}</span>
                  </div>
                )}

                {data.store.phone && (
                  <a
                    href={`https://wa.me/${cleanPhoneForWa(data.store.phone)}`}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 text-blue-400 font-medium pt-1"
                  >
                    💬 Написать в поддержку магазина
                  </a>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Модальное окно фото вручения */}
        {photoModalOpen && data.proofPhotoUrl && (
          <div
            onClick={() => setPhotoModalOpen(false)}
            className="fixed inset-0 z-[90] bg-black/90 flex items-center justify-center p-4"
          >
            <img
              src={data.proofPhotoUrl}
              alt="Фото вручения заказа"
              className="max-w-full max-h-[85vh] rounded-2xl object-contain"
            />
          </div>
        )}
      </div>
    </div>
  );
}
