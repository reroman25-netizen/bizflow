"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import {
  Bike,
  Car,
  CheckCircle2,
  Clock,
  Footprints,
  History,
  MapPin,
  Navigation,
  Package,
  Phone,
  RefreshCw,
  Store,
  Truck,
  Wallet,
  LogOut,
  ExternalLink,
  AlertCircle,
  Download,
  Send,
  X,
} from "lucide-react";

interface CourierProfile {
  id: string;
  business_id: string;
  name: string;
  phone: string;
  transport_type: "car" | "moto" | "bicycle" | "foot";
  work_zone: string;
  work_schedule: string;
  payout_per_delivery: number;
  invite_token: string;
  is_online: boolean;
  last_lat: number | null;
  last_lng: number | null;
  completed_count: number;
  total_earned: number;
}

interface CourierBusinessInfo {
  id: string;
  name: string;
  city: string;
  cityCenter: { lat: number; lng: number };
  pickupAddress: string;
  pickupLat: number;
  pickupLng: number;
  pickupEntrance: string;
  pickupPhone: string;
  pickupComment: string;
}

interface CourierDeliveryItem {
  id: string;
  order_id: string;
  status: string;
  courier_payout: number;
  pickup_address: string;
  pickup_lat: number | null;
  pickup_lng: number | null;
  dropoff_address: string;
  dropoff_lat: number | null;
  dropoff_lng: number | null;
  distance_km: number | null;
  eta_minutes: number | null;
  assigned_at: string | null;
  accepted_at: string | null;
  picked_up_at: string | null;
  delivered_at: string | null;
  created_at: string;
  order?: {
    id: string;
    order_code: string;
    client_name: string;
    client_phone: string;
    comment: string;
    total_price: number;
    payment_method: string;
    payment_status: string;
    items: { name: string; quantity: number; price: number }[];
  } | null;
}

type CourierTab = "new" | "active" | "completed" | "history";

function formatKZT(n: number): string {
  return new Intl.NumberFormat("ru-RU").format(Math.round(n || 0)) + " ₸";
}

function formatShortTime(iso?: string | null): string {
  if (!iso) return "";
  try {
    return new Date(iso).toLocaleString("ru-RU", {
      day: "2-digit",
      month: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return "";
  }
}

const TRANSPORT_META: Record<string, { label: string }> = {
  car: { label: "Авто" },
  moto: { label: "Мото" },
  bicycle: { label: "Вело" },
  foot: { label: "Пеший" },
};

/**
 * Интерактивная карта маршрута (Leaflet + OSRM) без платных API-ключей
 */
function CourierRouteMap(props: {
  courierLat: number | null;
  courierLng: number | null;
  pickupLat: number;
  pickupLng: number;
  pickupLabel: string;
  dropoffLat: number | null;
  dropoffLng: number | null;
  dropoffLabel: string;
}) {
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapInstanceRef = useRef<unknown>(null);
  const [routeStats, setRouteStats] = useState<{ km: number; min: number } | null>(null);

  useEffect(() => {
    if (typeof window === "undefined") return;

    const ensureLeaflet = (): Promise<unknown> => {
      const win = window as unknown as { L?: unknown };
      if (win.L) return Promise.resolve(win.L);

      return new Promise((resolve, reject) => {
        if (!document.getElementById("leaflet-css")) {
          const link = document.createElement("link");
          link.id = "leaflet-css";
          link.rel = "stylesheet";
          link.href = "https://unpkg.com/leaflet@1.9.4/dist/leaflet.css";
          document.head.appendChild(link);
        }
        const existingScript = document.getElementById("leaflet-js") as HTMLScriptElement | null;
        if (existingScript) {
          existingScript.addEventListener("load", () => resolve((window as unknown as { L?: unknown }).L));
          return;
        }
        const script = document.createElement("script");
        script.id = "leaflet-js";
        script.src = "https://unpkg.com/leaflet@1.9.4/dist/leaflet.js";
        script.async = true;
        script.onload = () => resolve((window as unknown as { L?: unknown }).L);
        script.onerror = () => reject(new Error("Leaflet load error"));
        document.body.appendChild(script);
      });
    };

    let cancelled = false;

    ensureLeaflet()
      .then(async (LAny) => {
        if (cancelled || !mapContainerRef.current || !LAny) return;
        const L = LAny as {
          map: (el: HTMLElement, opts?: Record<string, unknown>) => {
            setView: (center: [number, number], zoom: number) => void;
            fitBounds: (bounds: [number, number][], opts?: Record<string, unknown>) => void;
            remove: () => void;
          };
          tileLayer: (url: string, opts?: Record<string, unknown>) => { addTo: (m: unknown) => void };
          divIcon: (opts: Record<string, unknown>) => unknown;
          marker: (coords: [number, number], opts?: Record<string, unknown>) => {
            addTo: (m: unknown) => { bindPopup: (html: string) => void };
          };
          polyline: (coords: [number, number][], opts?: Record<string, unknown>) => {
            addTo: (m: unknown) => void;
          };
        };

        if (mapInstanceRef.current) {
          try {
            (mapInstanceRef.current as { remove: () => void }).remove();
          } catch {
            // ignore
          }
          mapInstanceRef.current = null;
        }

        const map = L.map(mapContainerRef.current, {
          zoomControl: false,
          attributionControl: false,
        });
        mapInstanceRef.current = map;

        L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
          maxZoom: 19,
        }).addTo(map);

        const points: [number, number][] = [];

        const makePin = (bg: string, label: string) =>
          L.divIcon({
            className: "",
            html: `<div style="background:${bg};color:#fff;font-weight:800;font-size:11px;padding:4px 8px;border-radius:999px;border:2px solid #fff;box-shadow:0 4px 12px rgba(0,0,0,0.28);white-space:nowrap;transform:translate(-50%,-50%)">${label}</div>`,
            iconSize: [0, 0],
          });

        if (props.courierLat != null && props.courierLng != null) {
          const cPt: [number, number] = [props.courierLat, props.courierLng];
          points.push(cPt);
          L.marker(cPt, { icon: makePin("#0071E3", "Вы") })
            .addTo(map)
            .bindPopup("Ваша текущая геопозиция");
        }

        const pPt: [number, number] = [props.pickupLat, props.pickupLng];
        points.push(pPt);
        L.marker(pPt, { icon: makePin("#1D1D1F", "А · Забор") })
          .addTo(map)
          .bindPopup(props.pickupLabel || "Точка забора");

        if (props.dropoffLat != null && props.dropoffLng != null) {
          const dPt: [number, number] = [props.dropoffLat, props.dropoffLng];
          points.push(dPt);
          L.marker(dPt, { icon: makePin("#34C759", "Б · Клиент") })
            .addTo(map)
            .bindPopup(props.dropoffLabel || "Адрес покупателя");
        }

        if (points.length >= 2) {
          map.fitBounds(points, { padding: [36, 36], maxZoom: 15 });

          // Строим дорожный маршрут через OSRM
          try {
            const coordStr = points.map(([lat, lng]) => `${lng},${lat}`).join(";");
            const osrmRes = await fetch(
              `https://router.project-osrm.org/route/v1/driving/${coordStr}?overview=full&geometries=geojson`
            );
            const osrmJson = await osrmRes.json();
            const route = osrmJson?.routes?.[0];
            if (!cancelled && route?.geometry?.coordinates) {
              const latLngs: [number, number][] = route.geometry.coordinates.map(
                (pair: [number, number]) => [pair[1], pair[0]]
              );
              L.polyline(latLngs, {
                color: "#0071E3",
                weight: 5,
                opacity: 0.88,
              }).addTo(map);
              setRouteStats({
                km: Math.round((Number(route.distance || 0) / 1000) * 10) / 10,
                min: Math.max(3, Math.round(Number(route.duration || 0) / 60)),
              });
              return;
            }
          } catch {
            // fallback straight polyline below
          }

          if (!cancelled) {
            L.polyline(points, {
              color: "#0071E3",
              weight: 4,
              dashArray: "6, 8",
            }).addTo(map);
          }
        } else {
          map.setView(pPt, 14);
        }
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [
    props.courierLat,
    props.courierLng,
    props.pickupLat,
    props.pickupLng,
    props.pickupLabel,
    props.dropoffLat,
    props.dropoffLng,
    props.dropoffLabel,
  ]);

  return (
    <div className="relative w-full h-56 sm:h-64 rounded-[22px] overflow-hidden border border-[#E5E5EA] bg-[#E9ECEF] shadow-sm">
      <div ref={mapContainerRef} className="w-full h-full z-0" />
      {routeStats && (
        <div className="absolute top-3 left-3 z-[400] px-3 py-1.5 rounded-full bg-[#1D1D1F]/90 backdrop-blur-md text-white text-xs font-bold shadow-md">
          Маршрут: {routeStats.km} км · ~{routeStats.min} мин
        </div>
      )}
    </div>
  );
}

export default function CourierCabinetPage() {
  const [loading, setLoading] = useState(true);
  const [inviteToken, setInviteToken] = useState("");
  const [phoneInput, setPhoneInput] = useState("+7 ");
  const [authError, setAuthError] = useState("");
  const [loggingIn, setLoggingIn] = useState(false);

  const [courier, setCourier] = useState<CourierProfile | null>(null);
  const [business, setBusiness] = useState<CourierBusinessInfo | null>(null);
  const [deliveries, setDeliveries] = useState<CourierDeliveryItem[]>([]);
  const [activeTab, setActiveTab] = useState<CourierTab>("active");
  const [busyActionId, setBusyActionId] = useState<string | null>(null);
  const [togglingShift, setTogglingShift] = useState(false);
  const [gpsCoords, setGpsCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [deferredPrompt, setDeferredPrompt] = useState<Event | null>(null);
  const [isStandalone, setIsStandalone] = useState(false);
  const [showPwaTip, setShowPwaTip] = useState(false);

  const captureBrowserGps = useCallback((): Promise<{ lat: number; lng: number } | null> => {
    return new Promise((resolve) => {
      if (typeof navigator === "undefined" || !navigator.geolocation) {
        resolve(null);
        return;
      }
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          const coords = {
            lat: Number(pos.coords.latitude.toFixed(6)),
            lng: Number(pos.coords.longitude.toFixed(6)),
          };
          setGpsCoords(coords);
          resolve(coords);
        },
        () => resolve(null),
        { enableHighAccuracy: true, timeout: 5000 }
      );
    });
  }, []);

  const syncCourierSession = useCallback(
    async (params: { token?: string; phone?: string; silent?: boolean }) => {
      if (!params.silent) setLoggingIn(true);
      setAuthError("");
      try {
        const tgWin =
          typeof window !== "undefined"
            ? (window as unknown as {
                Telegram?: {
                  WebApp?: {
                    ready?: () => void;
                    expand?: () => void;
                    initDataUnsafe?: { user?: { id?: number } };
                  };
                };
              })
            : undefined;
        tgWin?.Telegram?.WebApp?.ready?.();
        tgWin?.Telegram?.WebApp?.expand?.();
        const tgUserId = tgWin?.Telegram?.WebApp?.initDataUnsafe?.user?.id
          ? String(tgWin.Telegram.WebApp.initDataUnsafe.user.id)
          : "";

        const coords = await captureBrowserGps();

        const res = await fetch("/api/courier", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "login",
            inviteToken: params.token || "",
            phone: params.phone || "",
            telegramChatId: tgUserId,
            lat: coords?.lat ?? null,
            lng: coords?.lng ?? null,
          }),
        });
        const json = await res.json();
        if (!res.ok || !json.ok) {
          if (!params.silent) {
            setAuthError(json.error || "Не удалось войти в кабинет курьера.");
          }
          setLoading(false);
          return false;
        }

        setCourier(json.courier);
        setBusiness(json.business);
        const list: CourierDeliveryItem[] = Array.isArray(json.deliveries)
          ? json.deliveries
          : [];
        setDeliveries(list);
        setInviteToken(json.courier.invite_token);
        if (typeof window !== "undefined") {
          window.localStorage.setItem("tiyin_courier_token", json.courier.invite_token);
        }

        // Автоматически переключаем на «Новые», если есть непринятый заказ
        const hasNew = list.some((d) => ["queued", "request_sent"].includes(d.status));
        const hasActive = list.some((d) => ["courier_found", "picked_up"].includes(d.status));
        if (!params.silent) {
          if (hasNew && !hasActive) setActiveTab("new");
          else if (hasActive) setActiveTab("active");
        }
        setLoading(false);
        return true;
      } catch {
        if (!params.silent) {
          setAuthError("Ошибка сети. Проверьте интернет.");
        }
        setLoading(false);
        return false;
      } finally {
        setLoggingIn(false);
      }
    },
    [captureBrowserGps]
  );

  useEffect(() => {
    if (typeof window === "undefined") return;
    const standalone =
      window.matchMedia("(display-mode: standalone)").matches ||
      (window.navigator as unknown as { standalone?: boolean }).standalone === true;
    setIsStandalone(standalone);

    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e);
    };
    window.addEventListener("beforeinstallprompt", onBeforeInstall);

    const sp = new URLSearchParams(window.location.search);
    const urlInvite = (sp.get("invite") || "").trim();
    const savedToken = window.localStorage.getItem("tiyin_courier_token") || "";
    const tokenToUse = urlInvite || savedToken;

    const tgWin = window as unknown as {
      Telegram?: {
        WebApp?: {
          ready?: () => void;
          expand?: () => void;
          initDataUnsafe?: { user?: { id?: number } };
        };
      };
    };
    tgWin.Telegram?.WebApp?.ready?.();
    tgWin.Telegram?.WebApp?.expand?.();
    const hasTgUser = Boolean(tgWin.Telegram?.WebApp?.initDataUnsafe?.user?.id);

    if (tokenToUse) {
      setInviteToken(tokenToUse);
      syncCourierSession({ token: tokenToUse, silent: !urlInvite });
    } else if (hasTgUser) {
      syncCourierSession({ silent: true });
    } else {
      setLoading(false);
    }

    return () => window.removeEventListener("beforeinstallprompt", onBeforeInstall);
  }, [syncCourierSession]);

  const handleInstallCourierPwa = async () => {
    if (deferredPrompt) {
      const promptEvt = deferredPrompt as unknown as {
        prompt: () => Promise<void>;
      };
      await promptEvt.prompt();
      setDeferredPrompt(null);
      return;
    }
    setShowPwaTip((prev) => !prev);
  };

  // Автообновление заказов и передача GPS каждые 12 секунд, пока курьер на смене
  useEffect(() => {
    if (!courier || !inviteToken) return;
    const interval = window.setInterval(async () => {
      if (document.visibilityState !== "visible") return;
      const coords = courier.is_online ? await captureBrowserGps() : null;
      try {
        const res = await fetch("/api/courier", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "heartbeat",
            inviteToken,
            lat: coords?.lat ?? null,
            lng: coords?.lng ?? null,
          }),
        });
        const json = await res.json();
        if (res.ok && json.ok) {
          setCourier(json.courier);
          setBusiness(json.business);
          if (Array.isArray(json.deliveries)) {
            setDeliveries(json.deliveries);
          }
        }
      } catch {
        // ignore transient network errors
      }
    }, 12000);

    return () => window.clearInterval(interval);
  }, [courier, inviteToken, captureBrowserGps]);

  const handleToggleShift = async () => {
    if (!courier || !inviteToken) return;
    setTogglingShift(true);
    try {
      const coords = await captureBrowserGps();
      const res = await fetch("/api/courier", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "toggle_shift",
          inviteToken,
          isOnline: !courier.is_online,
          lat: coords?.lat ?? null,
          lng: coords?.lng ?? null,
        }),
      });
      const json = await res.json();
      if (res.ok && json.ok) {
        setCourier(json.courier);
        if (Array.isArray(json.deliveries)) setDeliveries(json.deliveries);
      }
    } finally {
      setTogglingShift(false);
    }
  };

  const handleOrderAction = async (
    deliveryId: string,
    orderAction: "accept" | "pickup" | "deliver" | "cancel"
  ) => {
    if (!inviteToken) return;
    setBusyActionId(deliveryId);
    try {
      const coords = await captureBrowserGps();
      const res = await fetch("/api/courier", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "order_action",
          inviteToken,
          deliveryId,
          orderAction,
          lat: coords?.lat ?? null,
          lng: coords?.lng ?? null,
        }),
      });
      const json = await res.json();
      if (res.ok && json.ok) {
        setCourier(json.courier);
        if (Array.isArray(json.deliveries)) setDeliveries(json.deliveries);
        if (orderAction === "accept") setActiveTab("active");
        if (orderAction === "deliver") setActiveTab("completed");
      }
    } finally {
      setBusyActionId(null);
    }
  };

  const buildYandexNavigatorUrl = (d: CourierDeliveryItem) => {
    const pLat = d.pickup_lat ?? business?.pickupLat;
    const pLng = d.pickup_lng ?? business?.pickupLng;
    const dLat = d.dropoff_lat;
    const dLng = d.dropoff_lng;
    const isPickedUp = d.status === "picked_up";

    const targetLat = isPickedUp ? dLat ?? pLat : pLat;
    const targetLng = isPickedUp ? dLng ?? pLng : pLng;
    if (targetLat != null && targetLng != null) {
      return `https://yandex.kz/maps/?rtext=~${targetLat},${targetLng}&rtt=auto`;
    }
    return `https://yandex.kz/maps/?text=${encodeURIComponent(
      isPickedUp ? d.dropoff_address : d.pickup_address
    )}`;
  };

  const build2GisRouteUrl = (d: CourierDeliveryItem) => {
    const isPickedUp = d.status === "picked_up";
    const targetAddr = isPickedUp ? d.dropoff_address : d.pickup_address;
    return `https://2gis.kz/search/${encodeURIComponent(targetAddr)}`;
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-[#F5F5F7] flex items-center justify-center p-4">
        <div className="text-sm font-semibold text-[#86868B]">
          Загружаем кабинет курьера...
        </div>
      </div>
    );
  }

  // LOGIN / INVITE ONBOARDING SCREEN
  if (!courier || !business) {
    return (
      <div className="min-h-screen bg-[#F5F5F7] text-[#1D1D1F] flex items-center justify-center p-4">
        <div className="w-full max-w-sm bg-white rounded-[28px] border border-[#E5E5EA] p-6 shadow-sm space-y-5">
          <div className="space-y-1.5 text-center">
            <div className="w-12 h-12 rounded-2xl bg-[#1D1D1F] text-white flex items-center justify-center mx-auto">
              <Truck className="w-6 h-6" />
            </div>
            <h1 className="text-xl font-bold tracking-tight pt-1">
              Кабинет курьера TIYIN OS
            </h1>
            <p className="text-xs text-[#86868B] leading-relaxed">
              Войдите по приглашению от магазина или по вашему номеру телефона, который добавил владелец.
            </p>
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              syncCourierSession({
                token: inviteToken.trim(),
                phone: phoneInput.trim(),
                silent: false,
              });
            }}
            className="space-y-3"
          >
            <div>
              <label className="text-xs font-semibold text-[#1D1D1F] block mb-1">
                Номер телефона курьера
              </label>
              <input
                type="tel"
                value={phoneInput}
                onChange={(e) => setPhoneInput(e.target.value)}
                placeholder="+7 7XX XXX XX XX"
                className="w-full px-3.5 py-3 rounded-2xl bg-[#F5F5F7] border border-[#E5E5EA] text-sm font-semibold focus:outline-none focus:bg-white focus:border-[#0071E3]"
              />
            </div>

            <div>
              <label className="text-xs font-semibold text-[#1D1D1F] block mb-1">
                Код приглашения (если есть)
              </label>
              <input
                type="text"
                value={inviteToken}
                onChange={(e) => setInviteToken(e.target.value)}
                placeholder="Вставьте код из ссылки"
                className="w-full px-3.5 py-2.5 rounded-2xl bg-[#F5F5F7] border border-[#E5E5EA] text-xs font-mono focus:outline-none focus:bg-white focus:border-[#0071E3]"
              />
            </div>

            {authError && (
              <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700 flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{authError}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={loggingIn}
              className="w-full py-3.5 rounded-2xl bg-[#0071E3] hover:bg-[#0062C4] text-white text-sm font-bold transition disabled:opacity-50"
            >
              {loggingIn ? "Входим..." : "Войти в кабинет курьера"}
            </button>
          </form>

          <div className="pt-2 border-t border-[#E5E5EA]/70 text-center space-y-2">
            <a
              href="https://t.me/tiyin_courier_bot"
              target="_blank"
              rel="noreferrer"
              className="w-full py-3 rounded-2xl bg-[#1D1D1F] hover:bg-[#2C2C2E] text-white text-xs font-bold inline-flex items-center justify-center gap-2 transition"
            >
              <Send className="w-3.5 h-3.5 text-[#54ABFF]" />
              <span>Открыть через @tiyin_courier_bot</span>
            </a>
          </div>
        </div>
      </div>
    );
  }

  const newDeliveries = deliveries.filter((d) =>
    ["queued", "request_sent"].includes(d.status)
  );
  const activeDeliveries = deliveries.filter((d) =>
    ["courier_found", "picked_up"].includes(d.status)
  );
  const todayStr = new Date().toISOString().slice(0, 10);
  const completedToday = deliveries.filter(
    (d) =>
      d.status === "delivered" &&
      String(d.delivered_at || d.created_at || "").startsWith(todayStr)
  );
  const allCompletedHistory = deliveries.filter((d) => d.status === "delivered");

  const focusDelivery = activeDeliveries[0] || newDeliveries[0] || null;
  const currentLat = gpsCoords?.lat ?? courier.last_lat ?? null;
  const currentLng = gpsCoords?.lng ?? courier.last_lng ?? null;

  const TransportIcon =
    courier.transport_type === "foot"
      ? Footprints
      : courier.transport_type === "bicycle" || courier.transport_type === "moto"
      ? Bike
      : Car;

  const renderDeliveryCard = (d: CourierDeliveryItem) => {
    const isNew = ["queued", "request_sent"].includes(d.status);
    const isAccepted = d.status === "courier_found";
    const isPickedUp = d.status === "picked_up";
    const isDone = d.status === "delivered";
    const busy = busyActionId === d.id;

    return (
      <div
        key={d.id}
        className="bg-white rounded-[24px] border border-[#E5E5EA] p-4 shadow-sm space-y-3.5"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="font-extrabold text-sm text-[#1D1D1F]">
              {d.order?.order_code || "Заказ"}
            </span>
            {isNew && (
              <span className="px-2.5 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200 text-[11px] font-bold">
                Новый заказ
              </span>
            )}
            {isAccepted && (
              <span className="px-2.5 py-0.5 rounded-full bg-blue-50 text-blue-700 text-[11px] font-bold">
                Еду в магазин
              </span>
            )}
            {isPickedUp && (
              <span className="px-2.5 py-0.5 rounded-full bg-indigo-50 text-indigo-700 text-[11px] font-bold">
                Везёт покупателю
              </span>
            )}
            {isDone && (
              <span className="px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 text-[11px] font-bold">
                Доставлен
              </span>
            )}
          </div>
          <span className="px-2.5 py-1 rounded-full bg-[#34C759]/12 text-[#248A3D] text-xs font-extrabold">
            +{formatKZT(d.courier_payout)}
          </span>
        </div>

        {/* Addresses A -> B */}
        <div className="space-y-2 text-xs">
          <div className="p-3 rounded-2xl bg-[#F5F5F7] space-y-0.5">
            <div className="text-[10px] font-bold uppercase tracking-wider text-[#86868B] flex items-center gap-1">
              <Store className="w-3.5 h-3.5 text-[#1D1D1F]" />
              <span>Точка А · Забрать в магазине</span>
            </div>
            <div className="font-bold text-[#1D1D1F] text-sm">
              {d.pickup_address || business.pickupAddress}
            </div>
            {(business.pickupEntrance || business.pickupComment) && (
              <div className="text-[11px] text-[#424245]">
                {[business.pickupEntrance, business.pickupComment].filter(Boolean).join(" · ")}
              </div>
            )}
          </div>

          <div className="p-3 rounded-2xl bg-[#34C759]/[0.07] border border-[#34C759]/20 space-y-0.5">
            <div className="text-[10px] font-bold uppercase tracking-wider text-[#248A3D] flex items-center gap-1">
              <MapPin className="w-3.5 h-3.5" />
              <span>Точка Б · Отвезти покупателю</span>
            </div>
            <div className="font-bold text-[#1D1D1F] text-sm">
              {d.dropoff_address}
            </div>
            {d.order?.comment && (
              <div className="text-[11px] text-[#424245]">{d.order.comment}</div>
            )}
          </div>
        </div>

        {/* Customer phone & Payment info */}
        {d.order && (
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <div>
              <div className="text-xs font-bold text-[#1D1D1F]">
                {d.order.client_name} • {d.order.client_phone}
              </div>
              <div className="text-[11px] text-[#86868B]">
                {d.order.payment_status === "paid"
                  ? "✅ Оплачено онлайн"
                  : `💵 Взять с клиента: ${formatKZT(d.order.total_price)} (${d.order.payment_method})`}
              </div>
            </div>

            {d.order.client_phone && (
              <a
                href={`tel:${d.order.client_phone.replace(/[^\d+]/g, "")}`}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-[#1D1D1F] text-white text-xs font-bold"
              >
                <Phone className="w-3.5 h-3.5" />
                <span>Позвонить</span>
              </a>
            )}
          </div>
        )}

        {/* Navigation buttons */}
        {!isDone && (
          <div className="grid grid-cols-2 gap-2">
            <a
              href={buildYandexNavigatorUrl(d)}
              target="_blank"
              rel="noreferrer"
              className="py-2.5 px-3 rounded-xl bg-amber-400 hover:bg-amber-500 text-neutral-950 text-xs font-extrabold flex items-center justify-center gap-1.5 transition"
            >
              <Navigation className="w-3.5 h-3.5" />
              <span>Яндекс Навигатор</span>
            </a>
            <a
              href={build2GisRouteUrl(d)}
              target="_blank"
              rel="noreferrer"
              className="py-2.5 px-3 rounded-xl bg-[#F5F5F7] hover:bg-[#EBEBF0] text-[#1D1D1F] text-xs font-bold flex items-center justify-center gap-1.5 transition"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              <span>Открыть в 2ГИС</span>
            </a>
          </div>
        )}

        {/* Step-by-step status progression button */}
        {isNew && (
          <button
            type="button"
            disabled={busy}
            onClick={() => handleOrderAction(d.id, "accept")}
            className="w-full py-3.5 rounded-2xl bg-[#34C759] hover:bg-[#2DB24E] text-white text-sm font-extrabold shadow-sm transition disabled:opacity-50"
          >
            {busy ? "Принимаем..." : "✅ Принять заказ"}
          </button>
        )}

        {isAccepted && (
          <button
            type="button"
            disabled={busy}
            onClick={() => handleOrderAction(d.id, "pickup")}
            className="w-full py-3.5 rounded-2xl bg-[#0071E3] hover:bg-[#0062C4] text-white text-sm font-extrabold shadow-sm transition disabled:opacity-50"
          >
            {busy ? "Обновляем..." : "📦 Забрал заказ в магазине"}
          </button>
        )}

        {isPickedUp && (
          <button
            type="button"
            disabled={busy}
            onClick={() => handleOrderAction(d.id, "deliver")}
            className="w-full py-3.5 rounded-2xl bg-[#34C759] hover:bg-[#2DB24E] text-white text-sm font-extrabold shadow-sm transition disabled:opacity-50"
          >
            {busy ? "Завершаем..." : "🏁 Передал покупателю"}
          </button>
        )}

        {isDone && (
          <div className="text-[11px] text-[#86868B] pt-1 border-t border-[#F5F5F7]">
            Доставлен: {formatShortTime(d.delivered_at || d.created_at)}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="min-h-screen bg-[#F5F5F7] text-[#1D1D1F] pb-24">
      {/* TOP COURIER SHIFT BAR */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-xl border-b border-[#E5E5EA] px-4 py-3">
        <div className="max-w-lg mx-auto flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-10 h-10 rounded-2xl bg-[#1D1D1F] text-white flex items-center justify-center shrink-0">
              <TransportIcon className="w-5 h-5" />
            </span>
            <div className="min-w-0">
              <div className="font-bold text-sm truncate">
                {courier.name} · {TRANSPORT_META[courier.transport_type]?.label || "Авто"}
              </div>
              <div className="text-[11px] text-[#86868B] truncate">
                {business.name} ({business.city})
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {!isStandalone && (
              <button
                type="button"
                onClick={handleInstallCourierPwa}
                className="px-2.5 py-2 rounded-full bg-[#1D1D1F] text-white text-[11px] font-bold inline-flex items-center gap-1"
                title="Установить как приложение"
              >
                <Download className="w-3.5 h-3.5 text-[#34C759]" />
                <span>PWA</span>
              </button>
            )}
            <button
              type="button"
              disabled={togglingShift}
              onClick={handleToggleShift}
              className={`px-3.5 py-2 rounded-full text-xs font-extrabold transition flex items-center gap-1.5 ${
                courier.is_online
                  ? "bg-[#34C759] text-white shadow-sm"
                  : "bg-[#F5F5F7] text-[#86868B] border border-[#E5E5EA]"
              }`}
            >
              <span
                className={`w-2 h-2 rounded-full ${
                  courier.is_online ? "bg-white animate-pulse" : "bg-[#86868B]"
                }`}
              />
              <span>{courier.is_online ? "На смене" : "Не на смене"}</span>
            </button>

            <button
              type="button"
              onClick={() => syncCourierSession({ token: inviteToken, silent: false })}
              title="Обновить"
              className="p-2 rounded-full bg-[#F5F5F7] text-[#1D1D1F]"
            >
              <RefreshCw className={`w-4 h-4 ${loggingIn ? "animate-spin" : ""}`} />
            </button>
          </div>
        </div>
      </header>

      {showPwaTip && (
        <div className="max-w-lg mx-auto px-4 pt-3">
          <div className="rounded-2xl bg-[#1D1D1F] text-white p-3.5 text-xs flex items-start justify-between gap-3">
            <div className="space-y-1">
              <div className="font-bold">Установите «TIYIN Курьер» на телефон:</div>
              <div className="text-white/80">
                Нажмите <strong>«Поделиться»</strong> внизу экрана (или меню <strong>⋮</strong> в Chrome) → <strong>«На экран «Домой»»</strong>.
              </div>
            </div>
            <button type="button" onClick={() => setShowPwaTip(false)}>
              <X className="w-4 h-4 text-white/60" />
            </button>
          </div>
        </div>
      )}

      <main className="max-w-lg mx-auto px-4 pt-4 space-y-4">
        {/* LIVE ROUTE MAP AT THE TOP OF COURIER CABINET */}
        <CourierRouteMap
          courierLat={currentLat}
          courierLng={currentLng}
          pickupLat={focusDelivery?.pickup_lat ?? business.pickupLat}
          pickupLng={focusDelivery?.pickup_lng ?? business.pickupLng}
          pickupLabel={focusDelivery?.pickup_address || business.pickupAddress || business.name}
          dropoffLat={focusDelivery?.dropoff_lat ?? null}
          dropoffLng={focusDelivery?.dropoff_lng ?? null}
          dropoffLabel={focusDelivery?.dropoff_address || ""}
        />

        {/* TAB 1: NEW ORDERS */}
        {activeTab === "new" && (
          <div className="space-y-3">
            <h2 className="text-base font-bold">
              Новые заказы ({newDeliveries.length})
            </h2>
            {newDeliveries.length === 0 ? (
              <div className="bg-white rounded-3xl border border-[#E5E5EA] p-6 text-center text-xs text-[#86868B]">
                Новых назначенных заказов пока нет. Держите тумблер «На смене» включённым.
              </div>
            ) : (
              newDeliveries.map(renderDeliveryCard)
            )}
          </div>
        )}

        {/* TAB 2: ACTIVE DELIVERIES */}
        {activeTab === "active" && (
          <div className="space-y-3">
            <h2 className="text-base font-bold">
              Выполняемые доставки ({activeDeliveries.length})
            </h2>
            {activeDeliveries.length === 0 ? (
              <div className="bg-white rounded-3xl border border-[#E5E5EA] p-6 text-center space-y-2">
                <div className="text-xs text-[#86868B]">
                  Сейчас нет активных доставок в пути.
                </div>
                {newDeliveries.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setActiveTab("new")}
                    className="px-4 py-2 rounded-full bg-[#34C759] text-white text-xs font-bold"
                  >
                    Смотреть новые заказы ({newDeliveries.length})
                  </button>
                )}
              </div>
            ) : (
              activeDeliveries.map(renderDeliveryCard)
            )}
          </div>
        )}

        {/* TAB 3: COMPLETED TODAY */}
        {activeTab === "completed" && (
          <div className="space-y-3">
            <h2 className="text-base font-bold">
              Завершённые сегодня ({completedToday.length})
            </h2>
            {completedToday.length === 0 ? (
              <div className="bg-white rounded-3xl border border-[#E5E5EA] p-6 text-center text-xs text-[#86868B]">
                Сегодня завершённых доставок пока нет.
              </div>
            ) : (
              completedToday.map(renderDeliveryCard)
            )}
          </div>
        )}

        {/* TAB 4: WORK HISTORY & EARNINGS */}
        {activeTab === "history" && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <div className="bg-white rounded-2xl border border-[#E5E5EA] p-4">
                <div className="text-xs text-[#86868B]">Всего доставок</div>
                <div className="text-2xl font-extrabold mt-1">
                  {courier.completed_count || allCompletedHistory.length}
                </div>
              </div>
              <div className="bg-white rounded-2xl border border-[#E5E5EA] p-4">
                <div className="text-xs text-[#86868B]">Заработано</div>
                <div className="text-2xl font-extrabold text-[#248A3D] mt-1">
                  {formatKZT(courier.total_earned)}
                </div>
              </div>
            </div>

            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold">История работы</h2>
              <button
                type="button"
                onClick={() => {
                  if (typeof window !== "undefined") {
                    window.localStorage.removeItem("tiyin_courier_token");
                  }
                  setCourier(null);
                  setBusiness(null);
                }}
                className="inline-flex items-center gap-1 text-xs font-semibold text-red-600"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Выйти</span>
              </button>
            </div>

            {allCompletedHistory.length === 0 ? (
              <div className="bg-white rounded-3xl border border-[#E5E5EA] p-6 text-center text-xs text-[#86868B]">
                История доставок пока пуста.
              </div>
            ) : (
              <div className="space-y-2.5">{allCompletedHistory.map(renderDeliveryCard)}</div>
            )}
          </div>
        )}
      </main>

      {/* MOBILE BOTTOM TABS FOR COURIER */}
      <nav className="fixed bottom-0 inset-x-0 z-30 bg-white/95 backdrop-blur-xl border-t border-[#E5E5EA] px-2 pt-1.5 pb-[max(0.5rem,env(safe-area-inset-bottom))]">
        <div className="max-w-lg mx-auto grid grid-cols-4 gap-1">
          {[
            {
              id: "new" as CourierTab,
              label: "Новые",
              badge: newDeliveries.length,
              icon: Package,
            },
            {
              id: "active" as CourierTab,
              label: "В работе",
              badge: activeDeliveries.length,
              icon: Navigation,
            },
            {
              id: "completed" as CourierTab,
              label: "Завершённые",
              badge: completedToday.length,
              icon: CheckCircle2,
            },
            {
              id: "history" as CourierTab,
              label: "История",
              badge: 0,
              icon: Wallet,
            },
          ].map((t) => {
            const Icon = t.icon;
            const active = activeTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setActiveTab(t.id)}
                className={`relative flex flex-col items-center justify-center py-1.5 rounded-xl transition ${
                  active ? "text-[#0071E3] font-bold" : "text-[#86868B] font-medium"
                }`}
              >
                <Icon className="w-5 h-5" />
                <span className="text-[10px] mt-0.5">{t.label}</span>
                {t.badge > 0 && (
                  <span className="absolute top-0.5 right-3 min-w-[16px] h-[16px] px-1 rounded-full bg-[#34C759] text-white text-[9px] font-extrabold flex items-center justify-center">
                    {t.badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
