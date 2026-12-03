"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import {
  Truck,
  Save,
  MapPin,
  Navigation,
  ShieldCheck,
  CheckCircle2,
  KeyRound,
  Lock,
  Zap,
  ChevronDown,
  ChevronUp,
  Bike,
  Plus,
  Copy,
  Check,
  Trash2,
  Phone,
  Sparkles,
  Wallet,
  Users,
  Search,
} from "lucide-react";
import { Business, DeliveryPricingMode } from "@/lib/types";
import { evaluateClientDelivery } from "@/lib/deliveryPricing";
import {
  canActivateFreeProTrial,
  hasActiveProAccess,
  SAAS_PRO_MONTHLY_PRICE,
} from "@/lib/proPlan";
import { formatKZT, formatDate } from "@/lib/format";
import { KZ_CITY_GEO_PRESETS, getCityGeoPreset } from "@/lib/kzGeo";

interface CourierRecord {
  id: string;
  name: string;
  phone: string;
  transport_type: "car" | "moto" | "bicycle" | "foot";
  work_zone: string;
  work_schedule: string;
  payout_per_delivery: number;
  max_concurrent_orders: number;
  invite_token: string;
  telegram_chat_id: string;
  is_active: boolean;
  is_online: boolean;
  completed_count: number;
  total_earned: number;
  created_at: string;
}

interface OwnDeliveryLogItem {
  id: string;
  order_id: string;
  status: string;
  courier_id: string | null;
  courier_name: string;
  courier_phone: string;
  courier_payout: number;
  pickup_address: string;
  dropoff_address: string;
  distance_km: number | null;
  assigned_at: string | null;
  accepted_at: string | null;
  picked_up_at: string | null;
  delivered_at: string | null;
  created_at: string;
  order?: {
    order_code: string;
    client_name: string;
    client_phone: string;
    total_price: number;
    payment_method: string;
    payment_status: string;
  } | null;
}

interface YandexDeliverySettingsProps {
  accessToken: string;
  business: Business;
  onBusinessUpdate: (patch: Partial<Business>) => void;
  onNotice: (msg: string) => void;
  onActivateProTrial: () => Promise<void>;
  activatingPro: boolean;
}

const TRANSPORT_OPTIONS = [
  { id: "car", label: "🚗 Автомобиль" },
  { id: "moto", label: "🏍 Мотоцикл" },
  { id: "bicycle", label: "🚲 Велосипед" },
  { id: "foot", label: "🚶 Пеший" },
];

const TRANSPORT_BADGE: Record<string, string> = {
  car: "🚗 Авто",
  moto: "🏍 Мото",
  bicycle: "🚲 Вело",
  foot: "🚶 Пеший",
};

/**
 * Мини-карта с пином Точки А (Leaflet + OpenStreetMap) для любого города Казахстана
 */
function PickupPointMapPreview(props: {
  lat: number;
  lng: number;
  cityLabel: string;
  onSelectCoords: (lat: number, lng: number) => void;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<unknown>(null);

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
        const existing = document.getElementById("leaflet-js") as HTMLScriptElement | null;
        if (existing) {
          existing.addEventListener("load", () => resolve((window as unknown as { L?: unknown }).L));
          return;
        }
        const script = document.createElement("script");
        script.id = "leaflet-js";
        script.src = "https://unpkg.com/leaflet@1.9.4/dist/leaflet.js";
        script.async = true;
        script.onload = () => resolve((window as unknown as { L?: unknown }).L);
        script.onerror = () => reject(new Error("Leaflet failed"));
        document.body.appendChild(script);
      });
    };

    let cancelled = false;
    ensureLeaflet()
      .then((LAny) => {
        if (cancelled || !containerRef.current || !LAny) return;
        const L = LAny as {
          map: (el: HTMLElement, opts?: Record<string, unknown>) => {
            setView: (c: [number, number], z: number) => void;
            on: (evt: string, fn: (e: { latlng: { lat: number; lng: number } }) => void) => void;
            remove: () => void;
          };
          tileLayer: (url: string, opts?: Record<string, unknown>) => { addTo: (m: unknown) => void };
          marker: (c: [number, number]) => { addTo: (m: unknown) => void };
        };

        if (mapRef.current) {
          try {
            (mapRef.current as { remove: () => void }).remove();
          } catch {
            // ignore
          }
          mapRef.current = null;
        }

        const map = L.map(containerRef.current, {
          zoomControl: true,
          attributionControl: false,
        });
        mapRef.current = map;
        map.setView([props.lat, props.lng], 15);

        L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
          maxZoom: 19,
        }).addTo(map);

        L.marker([props.lat, props.lng]).addTo(map);

        map.on("click", (e) => {
          props.onSelectCoords(
            Number(e.latlng.lat.toFixed(6)),
            Number(e.latlng.lng.toFixed(6))
          );
        });
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [props.lat, props.lng, props.cityLabel]);

  return (
    <div className="space-y-1.5">
      <div className="w-full h-44 rounded-2xl overflow-hidden border border-slate-200 bg-slate-100">
        <div ref={containerRef} className="w-full h-full z-0" />
      </div>
      <div className="text-[11px] text-slate-500">
        Нажмите на карту, чтобы поставить точку входа в ваш магазин/склад в г. <strong>{props.cityLabel}</strong>.
      </div>
    </div>
  );
}

export function YandexDeliverySettings({
  accessToken,
  business,
  onBusinessUpdate,
  onNotice,
  onActivateProTrial,
  activatingPro,
}: YandexDeliverySettingsProps) {
  const [hubTab, setHubTab] = useState<"own_couriers" | "city_and_rates">("own_couriers");
  const [ownSubTab, setOwnSubTab] = useState<"trips" | "team">("trips");

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  // City & Point A (shared across all Kazakhstan cities & both delivery engines)
  const initialCityPreset = getCityGeoPreset(business.city || "Алматы");
  const [selectedCity, setSelectedCity] = useState(business.city || initialCityPreset.name);
  const [pickupAddress, setPickupAddress] = useState(
    business.delivery_pickup_address || business.address || ""
  );
  const [pickupLat, setPickupLat] = useState(
    business.delivery_pickup_lat != null
      ? String(business.delivery_pickup_lat)
      : String(initialCityPreset.lat)
  );
  const [pickupLng, setPickupLng] = useState(
    business.delivery_pickup_lng != null
      ? String(business.delivery_pickup_lng)
      : String(initialCityPreset.lng)
  );
  const [pickupEntrance, setPickupEntrance] = useState(
    business.delivery_pickup_entrance || ""
  );
  const [pickupPhone, setPickupPhone] = useState(
    business.delivery_pickup_phone || business.phone || ""
  );
  const [pickupComment, setPickupComment] = useState(
    business.delivery_pickup_comment || ""
  );
  const [locating, setLocating] = useState(false);
  const [savingCityPoint, setSavingCityPoint] = useState(false);

  // Own Couriers Platform state
  const [couriers, setCouriers] = useState<CourierRecord[]>([]);
  const [ownDeliveries, setOwnDeliveries] = useState<OwnDeliveryLogItem[]>([]);
  const [loadingCouriers, setLoadingCouriers] = useState(false);
  const [dispatchMode, setDispatchMode] = useState<"manual" | "auto">(
    (business as unknown as { courier_dispatch_mode?: string }).courier_dispatch_mode === "auto"
      ? "auto"
      : "manual"
  );
  const [defaultPayout, setDefaultPayout] = useState(
    String((business as unknown as { courier_default_payout?: number }).courier_default_payout ?? 800)
  );

  // Add Courier Modal/Form
  const [showAddCourier, setShowAddCourier] = useState(false);
  const [newCourierName, setNewCourierName] = useState("");
  const [newCourierPhone, setNewCourierPhone] = useState("+7 ");
  const [newCourierTransport, setNewCourierTransport] = useState<"car" | "moto" | "bicycle" | "foot">("car");
  const [newCourierZone, setNewCourierZone] = useState("Весь город");
  const [newCourierSchedule, setNewCourierSchedule] = useState("10:00 – 22:00");
  const [newCourierPayout, setNewCourierPayout] = useState("800");
  const [creatingCourier, setCreatingCourier] = useState(false);
  const [copiedInviteId, setCopiedInviteId] = useState<string | null>(null);

  // Trips & Payroll filters
  const [filterCourierId, setFilterCourierId] = useState<string>("all");
  const [filterPeriod, setFilterPeriod] = useState<"today" | "7d" | "30d" | "all">("all");

  // Storefront display settings (available on ALL plans)
  const [enabled, setEnabled] = useState(Boolean(business.delivery_enabled));
  const [pricingMode, setPricingMode] = useState<DeliveryPricingMode>(
    business.delivery_pricing_mode === "included" ? "included" : "fixed"
  );
  const [fixedPrice, setFixedPrice] = useState(
    business.delivery_fixed_price ? String(business.delivery_fixed_price) : "800"
  );
  const [freeFrom, setFreeFrom] = useState(
    business.delivery_free_from ? String(business.delivery_free_from) : ""
  );
  const [minOrder, setMinOrder] = useState(
    business.delivery_min_order ? String(business.delivery_min_order) : ""
  );
  const [showIncludedBadge, setShowIncludedBadge] = useState(
    business.delivery_show_included_badge !== false
  );

  // BYOK Yandex Delivery API settings (PRO / TIYIN AI only)
  const [apiEnabled, setApiEnabled] = useState(Boolean(business.delivery_api_enabled));
  const [yandexToken, setYandexToken] = useState("");
  const [yandexHasToken, setYandexHasToken] = useState(false);
  const [yandexTestMode, setYandexTestMode] = useState(false);
  const [showYandexGuide, setShowYandexGuide] = useState(false);

  const proActive = hasActiveProAccess(business);
  const canTryPro = canActivateFreeProTrial(business);
  const originUrl =
    typeof window !== "undefined" ? window.location.origin : "https://tiyin.kz";

  const loadAllDeliveryData = useCallback(async () => {
    if (!accessToken) return;
    setLoadingCouriers(true);
    try {
      const [delivRes, courRes] = await Promise.all([
        fetch("/api/dashboard/delivery", {
          headers: { Authorization: `Bearer ${accessToken}` },
        }),
        fetch("/api/dashboard/couriers", {
          headers: { Authorization: `Bearer ${accessToken}` },
        }),
      ]);

      if (delivRes.ok) {
        const json = await delivRes.json();
        if (json.settings) {
          const s = json.settings;
          setEnabled(Boolean(s.delivery_enabled));
          setApiEnabled(Boolean(s.delivery_api_enabled));
          setYandexHasToken(Boolean(s.yandex_has_token));
          setYandexTestMode(Boolean(s.yandex_test_mode));
          setPricingMode(s.delivery_pricing_mode === "included" ? "included" : "fixed");
          setFixedPrice(
            s.delivery_fixed_price !== undefined ? String(s.delivery_fixed_price) : "800"
          );
          setFreeFrom(s.delivery_free_from ? String(s.delivery_free_from) : "");
          setMinOrder(s.delivery_min_order ? String(s.delivery_min_order) : "");
          setShowIncludedBadge(s.delivery_show_included_badge !== false);
          if (s.delivery_pickup_address) setPickupAddress(s.delivery_pickup_address);
          if (s.delivery_pickup_lat != null) setPickupLat(String(s.delivery_pickup_lat));
          if (s.delivery_pickup_lng != null) setPickupLng(String(s.delivery_pickup_lng));
          if (s.delivery_pickup_entrance) setPickupEntrance(s.delivery_pickup_entrance);
          if (s.delivery_pickup_phone) setPickupPhone(s.delivery_pickup_phone);
          if (s.delivery_pickup_comment) setPickupComment(s.delivery_pickup_comment);
        }
      }

      if (courRes.ok) {
        const cJson = await courRes.json();
        if (Array.isArray(cJson.couriers)) setCouriers(cJson.couriers);
        if (Array.isArray(cJson.deliveries)) setOwnDeliveries(cJson.deliveries);
        if (cJson.settings) {
          if (cJson.settings.city) setSelectedCity(cJson.settings.city);
          if (cJson.settings.delivery_pickup_address) {
            setPickupAddress(cJson.settings.delivery_pickup_address);
          }
          if (cJson.settings.delivery_pickup_lat != null) {
            setPickupLat(String(cJson.settings.delivery_pickup_lat));
          }
          if (cJson.settings.delivery_pickup_lng != null) {
            setPickupLng(String(cJson.settings.delivery_pickup_lng));
          }
          setDispatchMode(cJson.settings.courier_dispatch_mode === "auto" ? "auto" : "manual");
          setDefaultPayout(String(cJson.settings.courier_default_payout ?? 800));
          setNewCourierPayout(String(cJson.settings.courier_default_payout ?? 800));
        }
      }
    } catch {
      // ignore
    } finally {
      setLoadingCouriers(false);
    }
  }, [accessToken]);

  useEffect(() => {
    loadAllDeliveryData();
  }, [loadAllDeliveryData]);

  const handleCityChange = (nextCity: string) => {
    setSelectedCity(nextCity);
    const preset = getCityGeoPreset(nextCity);
    setPickupLat(String(preset.lat));
    setPickupLng(String(preset.lng));
  };

  const handleDetectLocation = () => {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      setError("Геолокация не поддерживается в этом браузере.");
      return;
    }
    setLocating(true);
    setError("");
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setPickupLat(pos.coords.latitude.toFixed(6));
        setPickupLng(pos.coords.longitude.toFixed(6));
        setLocating(false);
        onNotice("GPS-координаты точки отправки определены!");
      },
      () => {
        setLocating(false);
        setError("Не удалось получить геолокацию. Нажмите прямо на карту ниже.");
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  const handleSaveCityAndDispatch = async (overrideMode?: "manual" | "auto", forceGeocode = false) => {
    if (!accessToken) return;
    setSavingCityPoint(true);
    setError("");
    const activeMode = overrideMode || dispatchMode;
    try {
      const res = await fetch("/api/dashboard/couriers", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({
          action: "save_city_and_pickup",
          city: selectedCity,
          delivery_pickup_address: pickupAddress.trim(),
          delivery_pickup_lat: forceGeocode ? null : pickupLat.trim() ? Number(pickupLat) : null,
          delivery_pickup_lng: forceGeocode ? null : pickupLng.trim() ? Number(pickupLng) : null,
          delivery_pickup_entrance: pickupEntrance.trim(),
          delivery_pickup_phone: pickupPhone.trim(),
          delivery_pickup_comment: pickupComment.trim(),
          courier_dispatch_mode: activeMode,
          courier_default_payout: Number(defaultPayout || 800),
          forceGeocode,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error || "Не удалось сохранить город и точку А");
        return;
      }
      if (json.settings) {
        if (json.settings.delivery_pickup_lat != null) {
          setPickupLat(String(json.settings.delivery_pickup_lat));
        }
        if (json.settings.delivery_pickup_lng != null) {
          setPickupLng(String(json.settings.delivery_pickup_lng));
        }
        onBusinessUpdate({
          city: json.settings.city,
          delivery_pickup_address: json.settings.delivery_pickup_address,
          delivery_pickup_lat: json.settings.delivery_pickup_lat,
          delivery_pickup_lng: json.settings.delivery_pickup_lng,
          delivery_pickup_entrance: json.settings.delivery_pickup_entrance,
          delivery_pickup_phone: json.settings.delivery_pickup_phone,
          delivery_pickup_comment: json.settings.delivery_pickup_comment,
        });
      }
      onNotice(
        forceGeocode
          ? `Адрес найден на карте в г. ${selectedCity}!`
          : "Город, точка отправки и настройки курьеров сохранены!"
      );
    } catch {
      setError("Ошибка сети при сохранении настроек.");
    } finally {
      setSavingCityPoint(false);
    }
  };

  const handleCreateCourier = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!accessToken || !newCourierName.trim() || !newCourierPhone.trim()) return;
    setCreatingCourier(true);
    setError("");
    try {
      const res = await fetch("/api/dashboard/couriers", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({
          action: "create_courier",
          name: newCourierName.trim(),
          phone: newCourierPhone.trim(),
          transport_type: newCourierTransport,
          work_zone: newCourierZone.trim() || "Весь город",
          work_schedule: newCourierSchedule.trim() || "10:00 – 22:00",
          payout_per_delivery: Number(newCourierPayout || defaultPayout || 800),
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.courier) {
        setError(json.error || "Не удалось добавить курьера");
        return;
      }
      setCouriers((prev) => [...prev, json.courier]);
      setNewCourierName("");
      setNewCourierPhone("+7 ");
      setShowAddCourier(false);
      onNotice(`Курьер ${json.courier.name} добавлен! Отправьте ему ссылку-приглашение.`);
    } catch {
      setError("Ошибка сети при добавлении курьера.");
    } finally {
      setCreatingCourier(false);
    }
  };

  const handleDeleteCourier = async (courierId: string, courierName: string) => {
    if (!accessToken) return;
    if (!window.confirm(`Удалить курьера «${courierName}»?`)) return;
    const res = await fetch(
      `/api/dashboard/couriers?courierId=${encodeURIComponent(courierId)}`,
      {
        method: "DELETE",
        headers: { Authorization: `Bearer ${accessToken}` },
      }
    );
    if (res.ok) {
      setCouriers((prev) => prev.filter((c) => c.id !== courierId));
      onNotice(`Курьер ${courierName} удалён.`);
    }
  };

  const handleSaveRatesAndYandex = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!accessToken) return;
    setSaving(true);
    setError("");
    try {
      await handleSaveCityAndDispatch(dispatchMode, false);
      const res = await fetch("/api/dashboard/delivery", {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({
          delivery_enabled: enabled,
          delivery_api_enabled: proActive ? apiEnabled : false,
          yandex_api_token: yandexToken.trim(),
          yandex_test_mode: yandexTestMode,
          delivery_pricing_mode: pricingMode,
          delivery_fixed_price: Number(fixedPrice || 0),
          delivery_free_from: freeFrom.trim() ? Number(freeFrom) : null,
          delivery_min_order: minOrder.trim() ? Number(minOrder) : null,
          delivery_show_included_badge: showIncludedBadge,
          delivery_pickup_address: pickupAddress.trim(),
          delivery_pickup_lat: pickupLat.trim() ? Number(pickupLat) : null,
          delivery_pickup_lng: pickupLng.trim() ? Number(pickupLng) : null,
          delivery_pickup_entrance: pickupEntrance.trim(),
          delivery_pickup_phone: pickupPhone.trim(),
          delivery_pickup_comment: pickupComment.trim(),
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error || "Не удалось сохранить настройки доставки.");
        return;
      }
      if (json.settings) {
        setYandexHasToken(Boolean(json.settings.yandex_has_token));
        setYandexToken("");
        onBusinessUpdate(json.settings);
      }
      onNotice("Настройки доставки сохранены!");
    } catch {
      setError("Ошибка сети при сохранении.");
    } finally {
      setSaving(false);
    }
  };

  const previewEval = evaluateClientDelivery(
    {
      delivery_enabled: true,
      delivery_pricing_mode: pricingMode,
      delivery_fixed_price: Number(fixedPrice || 0),
      delivery_free_from: freeFrom.trim() ? Number(freeFrom) : null,
      delivery_min_order: minOrder.trim() ? Number(minOrder) : null,
      delivery_show_included_badge: showIncludedBadge,
    },
    2500
  );

  // Filter deliveries for business ledger & salary calculation
  const nowMs = Date.now();
  const todayIsoPrefix = new Date().toISOString().slice(0, 10);
  const filteredTrips = ownDeliveries.filter((d) => {
    if (filterCourierId !== "all" && d.courier_id !== filterCourierId) return false;
    if (filterPeriod === "today") {
      return String(d.created_at || "").startsWith(todayIsoPrefix);
    }
    if (filterPeriod === "7d") {
      return nowMs - new Date(d.created_at).getTime() <= 7 * 86400 * 1000;
    }
    if (filterPeriod === "30d") {
      return nowMs - new Date(d.created_at).getTime() <= 30 * 86400 * 1000;
    }
    return true;
  });

  const completedFilteredTrips = filteredTrips.filter((d) => d.status === "delivered");
  const activeFilteredTrips = filteredTrips.filter((d) =>
    ["queued", "request_sent", "courier_found", "picked_up"].includes(d.status)
  );
  const totalCourierPayroll = completedFilteredTrips.reduce(
    (acc, d) => acc + Number(d.courier_payout || 0),
    0
  );

  return (
    <div className="space-y-4 max-w-2xl">
      <div>
        <h1 className="text-2xl font-bold text-neutral-950">
          Доставка и курьерская платформа
        </h1>
        <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
          Собственные курьеры бизнеса (кабинет курьера с картой, автораспределение и расчёт зарплаты) + Яндекс Доставка
        </p>
      </div>

      {/* TOP HUB SWITCHER */}
      <div className="grid grid-cols-2 gap-1.5 p-1 rounded-2xl bg-slate-200/80">
        <button
          type="button"
          onClick={() => setHubTab("own_couriers")}
          className={`py-2.5 px-3 rounded-xl text-xs sm:text-sm font-bold flex items-center justify-center gap-1.5 transition ${
            hubTab === "own_couriers"
              ? "bg-white text-neutral-950 shadow-sm"
              : "text-slate-600 hover:text-neutral-950"
          }`}
        >
          <Bike className="w-4 h-4 text-emerald-600" />
          <span>Мои курьеры ({couriers.length})</span>
        </button>

        <button
          type="button"
          onClick={() => setHubTab("city_and_rates")}
          className={`py-2.5 px-3 rounded-xl text-xs sm:text-sm font-bold flex items-center justify-center gap-1.5 transition ${
            hubTab === "city_and_rates"
              ? "bg-white text-neutral-950 shadow-sm"
              : "text-slate-600 hover:text-neutral-950"
          }`}
        >
          <MapPin className="w-4 h-4 text-amber-600" />
          <span>Город ({selectedCity}), тарифы и Яндекс</span>
        </button>
      </div>

      {error && (
        <div className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-2xl px-4 py-3">
          {error}
        </div>
      )}

      {/* ================================================================= */}
      {/* TAB 1: OWN COURIERS PLATFORM (TRIPS/SALARY + TEAM/AUTODISPATCH)   */}
      {/* ================================================================= */}
      {hubTab === "own_couriers" && (
        <div className="space-y-4">
          {/* City quick-reminder banner */}
          <div className="bg-white rounded-2xl border border-slate-200/90 px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div>
              Город работы курьеров:{" "}
              <strong className="text-neutral-950">{selectedCity}</strong>
              {pickupAddress ? ` · Точка забора: ${pickupAddress}` : " · Укажите адрес точки забора"}
            </div>
            <button
              type="button"
              onClick={() => setHubTab("city_and_rates")}
              className="text-xs font-bold text-[#0071E3] hover:underline"
            >
              Изменить город / карту →
            </button>
          </div>

          {/* Sub-tabs inside Own Couriers */}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setOwnSubTab("trips")}
              className={`px-4 py-2 rounded-full text-xs font-bold transition ${
                ownSubTab === "trips"
                  ? "bg-neutral-950 text-white"
                  : "bg-white border border-slate-200 text-slate-700 hover:bg-slate-50"
              }`}
            >
              Доставки и зарплата
            </button>
            <button
              type="button"
              onClick={() => setOwnSubTab("team")}
              className={`px-4 py-2 rounded-full text-xs font-bold transition ${
                ownSubTab === "team"
                  ? "bg-neutral-950 text-white"
                  : "bg-white border border-slate-200 text-slate-700 hover:bg-slate-50"
              }`}
            >
              Курьеры ({couriers.length}) и автораспределение
            </button>
          </div>

          {/* SUB-TAB A: TRIPS LEDGER & PAYROLL FOR BUSINESS */}
          {ownSubTab === "trips" && (
            <div className="space-y-4">
              {/* Summary metrics */}
              <div className="grid grid-cols-3 gap-2.5">
                <div className="bg-white rounded-2xl border border-slate-200/90 p-3.5">
                  <div className="text-[11px] text-slate-500">Выполнено</div>
                  <div className="text-xl font-extrabold text-neutral-950 mt-0.5">
                    {completedFilteredTrips.length}
                  </div>
                </div>
                <div className="bg-white rounded-2xl border border-slate-200/90 p-3.5">
                  <div className="text-[11px] text-slate-500">В пути сейчас</div>
                  <div className="text-xl font-extrabold text-[#0071E3] mt-0.5">
                    {activeFilteredTrips.length}
                  </div>
                </div>
                <div className="bg-white rounded-2xl border border-slate-200/90 p-3.5">
                  <div className="text-[11px] text-slate-500">К выплате курьерам</div>
                  <div className="text-xl font-extrabold text-emerald-700 mt-0.5">
                    {formatKZT(totalCourierPayroll)}
                  </div>
                </div>
              </div>

              {/* Filters */}
              <div className="bg-white rounded-2xl border border-slate-200/90 p-3.5 flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  {[
                    { id: "today" as const, label: "Сегодня" },
                    { id: "7d" as const, label: "7 дней" },
                    { id: "30d" as const, label: "30 дней" },
                    { id: "all" as const, label: "Все" },
                  ].map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => setFilterPeriod(p.id)}
                      className={`px-3 py-1.5 rounded-xl text-xs font-bold transition ${
                        filterPeriod === p.id
                          ? "bg-neutral-950 text-white"
                          : "bg-slate-100 text-slate-700 hover:bg-slate-200"
                      }`}
                    >
                      {p.label}
                    </button>
                  ))}
                </div>

                <select
                  value={filterCourierId}
                  onChange={(e) => setFilterCourierId(e.target.value)}
                  className="px-3 py-1.5 rounded-xl border border-slate-200 text-xs font-semibold bg-white"
                >
                  <option value="all">Все курьеры</option>
                  {couriers.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({c.phone})
                    </option>
                  ))}
                </select>
              </div>

              {/* Trips History List */}
              {loadingCouriers ? (
                <div className="text-xs text-slate-400 py-6 text-center">
                  Загружаем историю доставок...
                </div>
              ) : filteredTrips.length === 0 ? (
                <div className="bg-white rounded-3xl border border-slate-200/90 p-8 text-center space-y-2.5">
                  <Truck className="w-8 h-8 text-slate-300 mx-auto" />
                  <div className="text-sm font-bold text-neutral-900">
                    Доставок за выбранный период пока нет
                  </div>
                  <p className="text-xs text-slate-500 max-w-sm mx-auto">
                    Добавьте своих курьеров во вкладке «Курьеры и автораспределение», затем нажмите «Назначить курьера» в любом заказе с доставкой.
                  </p>
                  <button
                    type="button"
                    onClick={() => setOwnSubTab("team")}
                    className="px-4 py-2 rounded-xl bg-neutral-950 text-white text-xs font-bold"
                  >
                    Перейти к списку курьеров →
                  </button>
                </div>
              ) : (
                <div className="space-y-2.5">
                  {filteredTrips.map((trip) => {
                    const isDone = trip.status === "delivered";
                    const isCancelled = trip.status === "cancelled";
                    return (
                      <div
                        key={trip.id}
                        className="bg-white rounded-2xl border border-slate-200/90 p-4 space-y-2 shadow-xs"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-extrabold text-sm text-neutral-950">
                              {trip.order?.order_code || "Заказ"}
                            </span>
                            <span
                              className={`px-2 py-0.5 rounded-md text-[11px] font-bold ${
                                isDone
                                  ? "bg-emerald-50 text-emerald-700"
                                  : isCancelled
                                  ? "bg-slate-100 text-slate-500"
                                  : "bg-blue-50 text-blue-700"
                              }`}
                            >
                              {isDone
                                ? "✅ Доставлен"
                                : isCancelled
                                ? "Отменён"
                                : trip.status === "picked_up"
                                ? "Везёт клиенту"
                                : trip.status === "courier_found"
                                ? "Курьер принял"
                                : "Ожидает принятия"}
                            </span>
                            <span className="text-xs font-semibold text-neutral-800">
                              Курьер: <strong>{trip.courier_name}</strong> ({trip.courier_phone})
                            </span>
                          </div>

                          <div className="flex items-center gap-1 text-xs font-extrabold text-emerald-700 bg-emerald-50 px-2.5 py-1 rounded-full">
                            <Wallet className="w-3.5 h-3.5" />
                            <span>{formatKZT(trip.courier_payout)}</span>
                          </div>
                        </div>

                        <div className="text-xs text-slate-600 space-y-0.5">
                          <div>
                            <span className="text-slate-400">Откуда:</span>{" "}
                            <strong className="text-neutral-800">{trip.pickup_address}</strong>
                          </div>
                          <div>
                            <span className="text-slate-400">Куда:</span>{" "}
                            <strong className="text-neutral-800">{trip.dropoff_address}</strong>
                            {trip.distance_km ? ` (~${trip.distance_km} км)` : ""}
                          </div>
                        </div>

                        <div className="text-[11px] text-slate-400 flex flex-wrap gap-3 pt-1 border-t border-slate-100">
                          <span>Назначен: {formatDate(trip.created_at)}</span>
                          {trip.delivered_at && (
                            <span className="text-emerald-700 font-medium">
                              Вручен: {formatDate(trip.delivered_at)}
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* SUB-TAB B: COURIER TEAM, INVITES & AUTODISPATCH */}
          {ownSubTab === "team" && (
            <div className="space-y-4">
              {/* Auto-dispatch mode card */}
              <div className="bg-white rounded-3xl border border-slate-200/90 p-5 shadow-sm space-y-3">
                <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-emerald-700">
                  <Sparkles className="w-4 h-4" />
                  <span>Алгоритм распределения заказов</span>
                </div>
                <p className="text-xs text-slate-500 leading-relaxed">
                  Система автоматически учитывает, кто из курьеров <strong>на смене</strong>, кто <strong>ближе к магазину</strong>, сколько заказов у него в руках, <strong>рабочую зону</strong> и <strong>тип транспорта</strong>.
                </p>

                <div className="grid sm:grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => {
                      setDispatchMode("manual");
                      handleSaveCityAndDispatch("manual", false);
                    }}
                    className={`text-left p-3.5 rounded-2xl border-2 transition ${
                      dispatchMode === "manual"
                        ? "border-neutral-950 bg-neutral-50"
                        : "border-slate-200 bg-white"
                    }`}
                  >
                    <div className="font-bold text-xs sm:text-sm text-neutral-950">
                      🎯 Умная подсказка (вручную)
                    </div>
                    <p className="text-[11px] text-slate-500 mt-1">
                      Менеджер нажимает «Назначить курьера» в заказе — система ставит оптимального курьера первым в списке.
                    </p>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setDispatchMode("auto");
                      handleSaveCityAndDispatch("auto", false);
                    }}
                    className={`text-left p-3.5 rounded-2xl border-2 transition ${
                      dispatchMode === "auto"
                        ? "border-emerald-600 bg-emerald-50/60"
                        : "border-slate-200 bg-white"
                    }`}
                  >
                    <div className="font-bold text-xs sm:text-sm text-neutral-950">
                      ⚡ Полный автопилот
                    </div>
                    <p className="text-[11px] text-slate-500 mt-1">
                      Новый заказ с доставкой автоматически назначается оптимальному свободному курьеру.
                    </p>
                  </button>
                </div>
              </div>

              {/* Add Courier Header + Button */}
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Users className="w-4 h-4 text-neutral-800" />
                  <h2 className="font-bold text-base text-neutral-950">
                    Мои курьеры ({couriers.length})
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => setShowAddCourier((prev) => !prev)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-neutral-950 hover:bg-neutral-800 text-white text-xs font-bold transition"
                >
                  <Plus className="w-4 h-4" />
                  <span>Добавить курьера</span>
                </button>
              </div>

              {/* Add Courier Form */}
              {showAddCourier && (
                <form
                  onSubmit={handleCreateCourier}
                  className="bg-white rounded-3xl border border-slate-200 p-5 shadow-sm space-y-3.5"
                >
                  <div className="font-bold text-sm text-neutral-950">
                    Новый курьер ({selectedCity})
                  </div>

                  <div className="grid sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-slate-600 mb-1">
                        Имя курьера
                      </label>
                      <input
                        type="text"
                        required
                        value={newCourierName}
                        onChange={(e) => setNewCourierName(e.target.value)}
                        placeholder="Например: Ерлан"
                        className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-600 mb-1">
                        Номер телефона
                      </label>
                      <input
                        type="tel"
                        required
                        value={newCourierPhone}
                        onChange={(e) => setNewCourierPhone(e.target.value)}
                        placeholder="+7 707 123 45 67"
                        className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1.5">
                      Тип транспорта
                    </label>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                      {TRANSPORT_OPTIONS.map((t) => (
                        <button
                          key={t.id}
                          type="button"
                          onClick={() =>
                            setNewCourierTransport(t.id as "car" | "moto" | "bicycle" | "foot")
                          }
                          className={`py-2 px-2.5 rounded-xl text-xs font-bold border transition ${
                            newCourierTransport === t.id
                              ? "bg-neutral-950 text-white border-neutral-950"
                              : "bg-slate-50 text-neutral-800 border-slate-200"
                          }`}
                        >
                          {t.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="grid sm:grid-cols-3 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-slate-600 mb-1">
                        Рабочая зона
                      </label>
                      <input
                        type="text"
                        value={newCourierZone}
                        onChange={(e) => setNewCourierZone(e.target.value)}
                        placeholder="Весь город / Центр"
                        className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-600 mb-1">
                        График работы
                      </label>
                      <input
                        type="text"
                        value={newCourierSchedule}
                        onChange={(e) => setNewCourierSchedule(e.target.value)}
                        placeholder="10:00 – 22:00"
                        className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-600 mb-1">
                        Оплата за заказ (₸)
                      </label>
                      <input
                        type="number"
                        min={0}
                        value={newCourierPayout}
                        onChange={(e) => setNewCourierPayout(e.target.value)}
                        placeholder="800"
                        className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold"
                      />
                    </div>
                  </div>

                  <div className="flex items-center gap-2 pt-1">
                    <button
                      type="submit"
                      disabled={creatingCourier}
                      className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition disabled:opacity-50"
                    >
                      {creatingCourier ? "Добавляем..." : "Сохранить курьера"}
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowAddCourier(false)}
                      className="px-4 py-2.5 rounded-xl bg-slate-100 text-xs font-semibold text-slate-600"
                    >
                      Отмена
                    </button>
                  </div>
                </form>
              )}

              {/* Couriers List */}
              {couriers.length === 0 ? (
                <div className="bg-white rounded-3xl border border-dashed border-slate-300 p-8 text-center space-y-2">
                  <div className="text-sm font-bold text-neutral-900">
                    У вас пока нет добавленных курьеров
                  </div>
                  <p className="text-xs text-slate-500">
                    Нажмите «+ Добавить курьера», укажите имя, телефон, транспорт и отправьте сотруднику ссылку-приглашение в кабинет курьера.
                  </p>
                </div>
              ) : (
                <div className="space-y-3">
                  {couriers.map((c) => {
                    const inviteLink = `${originUrl}/courier?invite=${encodeURIComponent(c.invite_token)}`;
                    const waText = encodeURIComponent(
                      `Привет, ${c.name}! Твой кабинет курьера «${business.name}» (${selectedCity}) в TIYIN OS: ${inviteLink}`
                    );
                    const waDigits = c.phone.replace(/\D/g, "");
                    return (
                      <div
                        key={c.id}
                        className="bg-white rounded-3xl border border-slate-200/90 p-4 shadow-xs space-y-3"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <div className="flex items-center gap-2 flex-wrap">
                              <span
                                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold ${
                                  c.is_online
                                    ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                                    : "bg-slate-100 text-slate-500"
                                }`}
                              >
                                <span
                                  className={`w-1.5 h-1.5 rounded-full ${
                                    c.is_online ? "bg-emerald-500" : "bg-slate-400"
                                  }`}
                                />
                                {c.is_online ? "На смене" : "Не на смене"}
                              </span>
                              <span className="font-extrabold text-sm text-neutral-950">
                                {c.name}
                              </span>
                              <span className="px-2 py-0.5 rounded-md bg-slate-100 text-xs font-semibold text-slate-700">
                                {TRANSPORT_BADGE[c.transport_type] || "🚗 Авто"}
                              </span>
                            </div>

                            <div className="text-xs text-slate-500 mt-1 flex flex-wrap gap-x-3 gap-y-1">
                              <span className="inline-flex items-center gap-1">
                                <Phone className="w-3 h-3" />
                                {c.phone}
                              </span>
                              <span>Зона: {c.work_zone}</span>
                              <span>График: {c.work_schedule}</span>
                              <span>Ставка: {formatKZT(c.payout_per_delivery)}/заказ</span>
                            </div>
                          </div>

                          <button
                            type="button"
                            onClick={() => handleDeleteCourier(c.id, c.name)}
                            title="Удалить курьера"
                            className="p-2 rounded-xl text-slate-400 hover:text-red-600 hover:bg-red-50 transition"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
                          <div className="text-xs text-slate-600">
                            Выполнено: <strong>{c.completed_count}</strong> • Начислено:{" "}
                            <strong className="text-emerald-700">{formatKZT(c.total_earned)}</strong>
                          </div>

                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                navigator.clipboard.writeText(inviteLink);
                                setCopiedInviteId(c.id);
                                setTimeout(() => setCopiedInviteId(null), 2000);
                              }}
                              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-xs font-bold text-neutral-900 transition"
                            >
                              {copiedInviteId === c.id ? (
                                <>
                                  <Check className="w-3.5 h-3.5 text-emerald-600" />
                                  <span className="text-emerald-700">Ссылка скопирована</span>
                                </>
                              ) : (
                                <>
                                  <Copy className="w-3.5 h-3.5" />
                                  <span>Приглашение</span>
                                </>
                              )}
                            </button>

                            <a
                              href={`https://wa.me/${waDigits}?text=${waText}`}
                              target="_blank"
                              rel="noreferrer"
                              className="px-3 py-1.5 rounded-xl bg-[#25D366] hover:bg-[#20BD5A] text-white text-xs font-bold transition"
                            >
                              WhatsApp
                            </a>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* ================================================================= */}
      {/* TAB 2: CITY (KAZAKHSTAN), POINT A MAP, RATES & YANDEX API         */}
      {/* ================================================================= */}
      {hubTab === "city_and_rates" && (
        <form onSubmit={handleSaveRatesAndYandex} className="space-y-4">
          {/* 1. KAZAKHSTAN CITY & POINT A LOCATION WITH INTERACTIVE MAP */}
          <div className="bg-white rounded-3xl border border-slate-200/90 p-5 shadow-sm space-y-4">
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-neutral-950">
              <MapPin className="w-4 h-4 text-[#0071E3]" />
              <span>Город и точка отправки заказов (Точка А)</span>
            </div>
            <p className="text-xs text-slate-500 leading-relaxed">
              Выберите ваш город Казахстана и точный адрес магазина/кухни — так адреса клиентов (например, «Абая 44») будут определяться строго в вашем городе без ошибок для курьеров и Яндекс Доставки.
            </p>

            <div className="grid sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-neutral-900 mb-1">
                  Город магазина / склада
                </label>
                <select
                  value={selectedCity}
                  onChange={(e) => handleCityChange(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm font-bold bg-white"
                >
                  {KZ_CITY_GEO_PRESETS.map((c) => (
                    <option key={c.name} value={c.name}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-neutral-900 mb-1">
                  Улица и дом точки забора
                </label>
                <div className="flex gap-1.5">
                  <input
                    type="text"
                    value={pickupAddress}
                    onChange={(e) => setPickupAddress(e.target.value)}
                    placeholder="Например: ул. Абая 44"
                    className="flex-1 px-3 py-2.5 rounded-xl border border-slate-300 text-sm"
                  />
                  <button
                    type="button"
                    disabled={savingCityPoint}
                    onClick={() => handleSaveCityAndDispatch(dispatchMode, true)}
                    title="Найти адрес на карте"
                    className="px-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-neutral-900 text-xs font-bold shrink-0"
                  >
                    <Search className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </div>

            <div className="grid sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Подъезд / этаж / ориентир
                </label>
                <input
                  type="text"
                  value={pickupEntrance}
                  onChange={(e) => setPickupEntrance(e.target.value)}
                  placeholder="Вход со двора, 1 этаж"
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Телефон точки забора для курьера
                </label>
                <input
                  type="tel"
                  value={pickupPhone}
                  onChange={(e) => setPickupPhone(e.target.value)}
                  placeholder="+7 707 123 45 67"
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-xs"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-[11px] font-mono text-slate-500">
                Координаты: {pickupLat}, {pickupLng}
              </div>
              <button
                type="button"
                onClick={handleDetectLocation}
                disabled={locating}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-xs font-bold text-neutral-900 transition"
              >
                <Navigation className="w-3.5 h-3.5 text-blue-600" />
                <span>{locating ? "Определяем..." : "Определить по GPS"}</span>
              </button>
            </div>

            <PickupPointMapPreview
              lat={Number(pickupLat) || getCityGeoPreset(selectedCity).lat}
              lng={Number(pickupLng) || getCityGeoPreset(selectedCity).lng}
              cityLabel={selectedCity}
              onSelectCoords={(newLat, newLng) => {
                setPickupLat(String(newLat));
                setPickupLng(String(newLng));
              }}
            />
          </div>

          {/* 2. CLIENT DELIVERY RULES ON STOREFRONT */}
          <div className="bg-white rounded-3xl border border-slate-200/90 p-5 shadow-sm space-y-4">
            <div className="flex items-center justify-between gap-3">
              <div>
                <div className="font-bold text-sm sm:text-base text-neutral-950">
                  Показывать условия доставки на витрине
                </div>
                <div className="text-xs text-slate-500 mt-0.5">
                  Клиент сразу видит цену доставки и порог бесплатной доставки
                </div>
              </div>
              <label className="inline-flex items-center gap-2 cursor-pointer shrink-0">
                <span className="text-xs font-semibold text-slate-600">
                  {enabled ? "Вкл" : "Выкл"}
                </span>
                <input
                  type="checkbox"
                  checked={enabled}
                  onChange={(e) => setEnabled(e.target.checked)}
                  className="w-5 h-5 rounded border-slate-300 accent-neutral-950"
                />
              </label>
            </div>

            <div className="space-y-2.5 pt-2 border-t border-slate-100">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => setPricingMode("fixed")}
                  className={`text-left p-3.5 rounded-2xl border-2 transition ${
                    pricingMode === "fixed"
                      ? "border-neutral-950 bg-neutral-50"
                      : "border-slate-200 hover:border-slate-300 bg-white"
                  }`}
                >
                  <div className="font-bold text-sm text-neutral-950">
                    Фиксированная цена
                  </div>
                  <p className="text-[11px] text-slate-500 mt-1">
                    Например: 800 ₸, а при заказе от 7 000 ₸ — бесплатно.
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => setPricingMode("included")}
                  className={`text-left p-3.5 rounded-2xl border-2 transition ${
                    pricingMode === "included"
                      ? "border-neutral-950 bg-neutral-50"
                      : "border-slate-200 hover:border-slate-300 bg-white"
                  }`}
                >
                  <div className="font-bold text-sm text-neutral-950">
                    Включена в стоимость
                  </div>
                  <p className="text-[11px] text-slate-500 mt-1">
                    Клиент не платит за доставку отдельно.
                  </p>
                </button>
              </div>

              {pricingMode === "fixed" ? (
                <div className="grid sm:grid-cols-3 gap-3 pt-1">
                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1">
                      Цена доставки (₸)
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={fixedPrice}
                      onChange={(e) => setFixedPrice(e.target.value)}
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm font-semibold"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1">
                      Бесплатно от (₸)
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={freeFrom}
                      onChange={(e) => setFreeFrom(e.target.value)}
                      placeholder="Напр. 7000"
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1">
                      Мин. сумма заказа (₸)
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={minOrder}
                      onChange={(e) => setMinOrder(e.target.value)}
                      placeholder="Необязательно"
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm"
                    />
                  </div>
                </div>
              ) : (
                <div className="space-y-3 pt-1">
                  <div className="flex items-center justify-between gap-3 bg-slate-50 rounded-2xl px-3.5 py-2.5 border border-slate-200/70">
                    <div className="text-xs font-semibold text-neutral-900">
                      Показывать пометку «Доставка включена в стоимость»
                    </div>
                    <input
                      type="checkbox"
                      checked={showIncludedBadge}
                      onChange={(e) => setShowIncludedBadge(e.target.checked)}
                      className="w-5 h-5 rounded border-slate-300 accent-neutral-950 shrink-0"
                    />
                  </div>
                </div>
              )}

              <div className="rounded-2xl bg-emerald-50/70 border border-emerald-200/70 px-3.5 py-2.5 flex items-center gap-2 text-xs text-emerald-950">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                <div>
                  <span>Так увидит клиент: </span>
                  <strong className="font-semibold">{previewEval.summaryLine}</strong>
                </div>
              </div>
            </div>
          </div>

          {/* 3. YANDEX DELIVERY BYOK API (OPTIONAL BACKUP OR PRIMARY) */}
          <div className="bg-white rounded-3xl border border-slate-200/90 p-5 shadow-sm space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                <span className="w-10 h-10 rounded-xl bg-amber-400 text-neutral-950 font-extrabold text-sm flex items-center justify-center shrink-0">
                  Я
                </span>
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-bold text-sm sm:text-base text-neutral-950">
                      Яндекс Доставка (ваш API-токен)
                    </span>
                    <span className="px-2 py-0.5 rounded-md bg-neutral-950 text-white text-[10px] font-bold">
                      PRO
                    </span>
                  </div>
                  <div className="text-xs text-slate-500 mt-0.5">
                    Можно использовать вместе со своими курьерами в часы пик
                  </div>
                </div>
              </div>

              {proActive && (
                <label className="inline-flex items-center gap-2 cursor-pointer shrink-0">
                  <span className="text-xs font-semibold text-slate-600">
                    {apiEnabled ? "Вкл" : "Выкл"}
                  </span>
                  <input
                    type="checkbox"
                    checked={apiEnabled}
                    onChange={(e) => setApiEnabled(e.target.checked)}
                    className="w-5 h-5 rounded border-slate-300 accent-neutral-950"
                  />
                </label>
              )}
            </div>

            {!proActive ? (
              <div className="rounded-2xl bg-amber-50 border border-amber-200/90 p-4 space-y-2.5">
                <div className="flex items-start gap-2">
                  <Lock className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                  <div className="text-xs text-amber-950">
                    Доступно на тарифе «Бизнес PRO» ({formatKZT(SAAS_PRO_MONTHLY_PRICE)}/мес). При этом платформа <strong>«Мои курьеры»</strong> работает на всех тарифах без ограничений.
                  </div>
                </div>
                {canTryPro && (
                  <button
                    type="button"
                    disabled={activatingPro}
                    onClick={onActivateProTrial}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-neutral-950 text-white text-xs font-bold"
                  >
                    <Zap className="w-3.5 h-3.5 text-amber-400" />
                    <span>{activatingPro ? "Включаем..." : "Попробовать PRO бесплатно 1 мес."}</span>
                  </button>
                )}
              </div>
            ) : (
              <div className="space-y-3 pt-2 border-t border-slate-100">
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600">
                      <KeyRound className="w-3.5 h-3.5" />
                      <span>API-токен Яндекс Доставки</span>
                    </label>
                    {yandexHasToken && (
                      <span className="text-[11px] font-semibold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-md">
                        Токен сохранён
                      </span>
                    )}
                  </div>
                  <input
                    type="password"
                    value={yandexToken}
                    onChange={(e) => setYandexToken(e.target.value)}
                    placeholder={
                      yandexHasToken
                        ? "Оставьте пустым, чтобы не менять"
                        : "Вставьте OAuth-токен Яндекс Доставки"
                    }
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm font-mono"
                  />
                </div>

                <div className="rounded-2xl border border-amber-200/70 bg-amber-50/50 overflow-hidden">
                  <button
                    type="button"
                    onClick={() => setShowYandexGuide((prev) => !prev)}
                    className="w-full px-3.5 py-2 flex items-center justify-between text-xs font-semibold text-amber-950"
                  >
                    <span>Инструкция подключения Яндекс API (3 шага)</span>
                    {showYandexGuide ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                  </button>
                  {showYandexGuide && (
                    <div className="px-3.5 pb-3 text-[11px] text-amber-950 space-y-1 border-t border-amber-200/50 pt-2">
                      <div>1. Зарегистрируйте кабинет на dostavka.yandex.kz/business.</div>
                      <div>2. Откройте раздел «Интеграция / API» и скопируйте токен.</div>
                      <div>3. Вставьте токен выше и нажмите «Сохранить».</div>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>

          <button
            type="submit"
            disabled={saving}
            className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 py-3.5 rounded-2xl bg-neutral-950 text-white text-sm font-semibold hover:bg-neutral-800 disabled:opacity-50 transition shadow-sm"
          >
            <Save className="w-4 h-4" />
            <span>{saving ? "Сохраняем..." : "Сохранить настройки доставки"}</span>
          </button>
        </form>
      )}
    </div>
  );
}
