"use client";
import { DeliveryMap } from "./DeliveryMap";
import { AppManagement } from "@/app/dashboard/AppManagement";
import { Card, MenuRow, Metrics, PrimaryButton } from "@/components/business-ui";
import { Loading } from "@/components/ui/Loading";
import { Navigation as Dock, useScreenPosition } from "@/components/ui/Navigation";

import { useState, useEffect, useCallback, useRef, useMemo } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  Bike,
  Check,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  Loader2,
  Home,
  Settings,
  MessageCircle,
  Navigation,
  Package,
  Phone,
  Plus,
  RefreshCw,
  Save,
  Sparkles,
  Store,
  Trash2,
  Users,
  Wallet,
  X,
} from "lucide-react";
import { getSupabaseClient } from "@/lib/supabaseClient";
import { LiveTrackingView } from "@/components/LiveTrackingView";
import "@/components/business-ui/design-tokens.css";
import { formatKZT, formatDate } from "@/lib/format";
import { getCityGeoPreset } from "@/lib/kzGeo";

interface CourierRecord {
  id: string;
  name: string;
  phone: string;
  transport_type: "car" | "moto" | "bicycle" | "foot";
  work_zone: string;
  work_schedule: string;
  payout_per_delivery: number;
  max_concurrent_orders: number;
  courier_invite_expires_at: string | null;
  courier_confirmation_pending: boolean;
  courier_verified_at: string | null;
  is_active: boolean;
  is_online: boolean;
  last_lat: number | null;
  last_lng: number | null;
  completed_count: number;
  total_earned: number;
  created_at: string;
}

interface DeliveryPoint { address: string; lat: number | null; lng: number | null }
interface Attribution { delivery_app?: string | null; delivery_source?: string | null; order_pickup?: DeliveryPoint | null }
interface DeliveryApp { id: string; name: string; connected: boolean }
interface Overview { pending: number; active: number; delivered: number; payroll: number }

interface PendingOrderItem extends Attribution {
  id: string;
  order_code: string;
  client_name: string;
  client_phone: string;
  delivery_address: string;
  comment: string;
  total_price: number;
  payment_method: string;
  payment_status: string;
  status: string;
  items: { name: string; quantity: number; price: number }[];
  created_at: string;
  reassignDeliveryId?: string;
  handoffRequired?: boolean;
}

interface OwnDeliveryItem extends Attribution {
  id: string;
  order_id: string;
  status: string;
  courier_id: string | null;
  courier_name: string;
  courier_phone: string;
  courier_payout: number;
  pickup_address: string;
  pickup_lat?: number | null;
  pickup_lng?: number | null;
  dropoff_address: string;
  dropoff_lat: number | null;
  dropoff_lng: number | null;
  distance_km: number | null;
  eta_minutes: number | null;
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

type AppTab = "home" | "dispatch" | "couriers" | "manage";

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

export interface DispatcherPreviewData {
  couriers: CourierRecord[];
  pendingOrders: PendingOrderItem[];
  deliveries: OwnDeliveryItem[];
}

export default function Dispatcher({ preview, initialApp = "", standToken }: {
  preview?: DispatcherPreviewData; initialApp?: string; standToken?: string;
}) {
  const [loading, setLoading] = useState(!preview);
  const [accessToken, setAccessToken] = useState("");
  const [businessSlug, setBusinessSlug] = useState("");
  const [businessName, setBusinessName] = useState(preview ? "Tamyr Studio" : "TIYIN Доставка");
  const [businessId, setBusinessId] = useState("");
  const [apps, setApps] = useState<DeliveryApp[]>([]);
  const [overview, setOverview] = useState<Overview>();
  const [scope, setScope] = useState(initialApp);
  const [statusFilter, setStatusFilter] = useState("all");
  const [editingApp, setEditingApp] = useState("");
  const [configBusy, setConfigBusy] = useState(false);
  const [connect, setConnect] = useState(false);
  const [payrollOpen, setPayrollOpen] = useState(false);
  const requests = useRef(0);
  const selectedScope = useRef(initialApp);

  const [activeTab, setActiveTab] = useState<AppTab>(initialApp ? "dispatch" : "home");
  useScreenPosition(activeTab);
  const [refreshing, setRefreshing] = useState(false);
  const [toast, setToast] = useState("");
  const [error, setError] = useState("");

  const [deferredPrompt, setDeferredPrompt] = useState<Event | null>(null);
  const [isStandalone, setIsStandalone] = useState(false);
  const [showIosPwaTip, setShowIosPwaTip] = useState(false);

  const [couriers, setCouriers] = useState<CourierRecord[]>(preview?.couriers ?? []);
  const [invitationLinks, setInvitationLinks] = useState<Record<string, string>>({});
  const [courierAuthBusy, setCourierAuthBusy] = useState<string | null>(null);
  const [deliveries, setDeliveries] = useState<OwnDeliveryItem[]>(preview?.deliveries ?? []);
  const [pendingOrders, setPendingOrders] = useState<PendingOrderItem[]>(preview?.pendingOrders ?? []);

  const [selectedCity, setSelectedCity] = useState("Алматы");
  const [pickupLat, setPickupLat] = useState("43.238949");
  const [pickupLng, setPickupLng] = useState("76.889709");
  const [dispatchMode, setDispatchMode] = useState<"manual" | "auto">("manual");
  const [defaultPayout, setDefaultPayout] = useState("800");
  const [savingSettings, setSavingSettings] = useState(false);

  const [assigningOrderId, setAssigningOrderId] = useState<string | null>(null);
  const [pickerOrderId, setPickerOrderId] = useState<string | null>(null);
  const [ranking, setRanking] = useState<{ orderId: string; suggestions: {
    courier: { id: string }; activeOrdersCount: number; zoneMatched: boolean;
  }[] }>();
  const [activeTrackCode, setActiveTrackCode] = useState<string | null>(null);

  const [addModalOpen, setAddModalOpen] = useState(false);
  const [newName, setNewName] = useState("");
  const [newPhone, setNewPhone] = useState("+7 ");
  const [newTransport, setNewTransport] = useState<"car" | "moto" | "bicycle" | "foot">("car");
  const [newZone, setNewZone] = useState("Весь город");
  const [newSchedule, setNewSchedule] = useState("10:00 – 22:00");
  const [newPayout, setNewPayout] = useState("800");
  const [creatingCourier, setCreatingCourier] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const [payrollCourierId, setPayrollCourierId] = useState("all");
  const [payrollResult, setPayrollResult] = useState<{ total: number; count: number } | null>();
  const [payrollPeriod, setPayrollPeriod] = useState<"today" | "7d" | "30d" | "all">("all");

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(""), 3000);
  };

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
    return () => window.removeEventListener("beforeinstallprompt", onBeforeInstall);
  }, []);

  const loadDeliveryHub = useCallback(async (token: string, silent = false) => {
    if (!token || selectedScope.current !== scope) return;
    if (!silent) setRefreshing(true);
    const request = ++requests.current;
    try {
      const res = await fetch("/api/dashboard/couriers" + (scope ? "?app=" + encodeURIComponent(scope) : ""), {
        headers: { Authorization: `Bearer ${token}` },
        cache: "no-store",
      });
      const json = await res.json();
      if (requests.current !== request) return;
      if (res.ok && json.ok) {
        setBusinessSlug(json.businessSlug || "");
        if (json.businessName) setBusinessName(json.businessName);
        setBusinessId(json.businessId || "");
        setApps(Array.isArray(json.apps) ? json.apps : []);
        setOverview(json.overview);
        setCouriers(Array.isArray(json.couriers) ? json.couriers : []);
        setDeliveries(Array.isArray(json.deliveries) ? json.deliveries : []);
        setPendingOrders(Array.isArray(json.pendingOrders) ? json.pendingOrders : []);
        if (json.settings && !silent) {
          const s = json.settings;
          const cityName = s.city || "Алматы";
          const preset = getCityGeoPreset(cityName);
          setSelectedCity(cityName);
          setPickupLat(
            s.delivery_pickup_lat != null ? String(s.delivery_pickup_lat) : String(preset.lat)
          );
          setPickupLng(
            s.delivery_pickup_lng != null ? String(s.delivery_pickup_lng) : String(preset.lng)
          );
          setDispatchMode(s.courier_dispatch_mode === "auto" ? "auto" : "manual");
          setDefaultPayout(String(s.courier_default_payout ?? 800));
          setNewPayout(String(s.courier_default_payout ?? 800));
        }
      } else {
        setError(json.error || "Диспетчерская недоступна");
        if (scope) {
          setDeliveries([]);
          setPendingOrders([]);
        }
      }
    } catch {
      if (requests.current === request) setError("Не удалось загрузить доставки");
    } finally {
      if (requests.current === request) {
        setRefreshing(false);
        setLoading(false);
      }
    }
  }, [scope]);

  useEffect(() => {
    if (preview) return;
    const init = async () => {
      const token = standToken || (await getSupabaseClient().auth.getSession()).data.session?.access_token || "";
      if (!token) {
        setLoading(false);
        return;
      }
      setAccessToken(token);
      await loadDeliveryHub(token, false);
    };
    init();
  }, [loadDeliveryHub, preview, standToken]);

  useEffect(() => {
    if (!accessToken) return;
    const interval = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        loadDeliveryHub(accessToken, true);
      }
    }, 12000);
    return () => window.clearInterval(interval);
  }, [accessToken, loadDeliveryHub]);

  const unifiedReady = overview !== undefined;
  const payrollVersion = overview?.payroll;
  useEffect(() => {
    if (!payrollOpen || !accessToken || !unifiedReady) return;
    const controller = new AbortController();
    setPayrollResult(undefined);
    const query = new URLSearchParams({ resource: "payroll", period: payrollPeriod });
    if (payrollCourierId !== "all") query.set("courier", payrollCourierId);
    void fetch("/api/dashboard/couriers?" + query, {
      signal: controller.signal, cache: "no-store",
      headers: { Authorization: "Bearer " + accessToken },
    }).then(async res => {
      if (!res.ok) throw Error();
      const result = await res.json();
      if (!controller.signal.aborted) setPayrollResult(result);
    }).catch(() => { if (!controller.signal.aborted) setPayrollResult(null); });
    return () => controller.abort();
  }, [payrollOpen,accessToken,unifiedReady,payrollVersion,payrollPeriod,payrollCourierId]);

  const handleInstallPwa = async () => {
    if (deferredPrompt) {
      const promptEvt = deferredPrompt as unknown as {
        prompt: () => Promise<void>;
        userChoice: Promise<{ outcome: string }>;
      };
      await promptEvt.prompt();
      setDeferredPrompt(null);
      return;
    }
    setShowIosPwaTip((prev) => !prev);
  };

  const toggleCourierPicker = async (orderId: string) => {
    if (pickerOrderId === orderId) { setPickerOrderId(null); return; }
    setPickerOrderId(orderId);
    setRanking(undefined);
    if (!accessToken) return;
    try {
      const res = await fetch("/api/dashboard/couriers", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${accessToken}` },
        body: JSON.stringify({ action: "rank_for_order", orderId }),
      });
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data.candidates)) setRanking({ orderId, suggestions: data.candidates });
      }
    } catch {
      // The verified team remains available if distance ranking is unavailable.
    }
  };

  const handleAssignCourier = async (
    orderId: string,
    courierId?: string,
    autoPick = false,
    reassignDeliveryId?: string,
    handoffRequired = false
  ) => {
    if (!accessToken) return;
    if (handoffRequired) {
      const target = couriers.find(courier => courier.id === courierId);
      if (!target || !window.confirm(`Подтвердите передачу уже забранного заказа курьеру «${target.name}».`)) return;
    }
    setAssigningOrderId(orderId);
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
          orderId,
          courierId,
          autoPick,
          reassignDeliveryId,
          confirmHandoff: handoffRequired,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error || "Не удалось назначить курьера");
        return;
      }
      setPickerOrderId(null);
      showToast(
        json.delivery?.courier_name
          ? `Назначен курьер: ${json.delivery.courier_name}`
          : "Курьер назначен!"
      );
      await loadDeliveryHub(accessToken, true);
    } catch {
      setError("Ошибка сети при назначении курьера");
    } finally {
      setAssigningOrderId(null);
    }
  };

  const advanceTestDelivery = async (id: string, action: "accept" | "pickup" | "deliver") => {
    if (!standToken) return;
    setError("");
    try {
      const res = await fetch("/design-system/delivery-test/courier", {
        method: "POST", headers: { Authorization: "Bearer " + standToken, "Content-Type": "application/json" },
        body: JSON.stringify({ id, action }),
      });
      if (!res.ok) throw Error();
      await loadDeliveryHub(standToken, true);
    } catch { setError("Тестовое действие недоступно"); }
  };

  const handleCreateCourier = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!accessToken || !newName.trim() || !newPhone.trim()) return;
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
          name: newName.trim(),
          phone: newPhone.trim(),
          transport_type: newTransport,
          work_zone: newZone.trim() || "Весь город",
          work_schedule: newSchedule.trim() || "10:00 – 22:00",
          payout_per_delivery: Number(newPayout || defaultPayout || 800),
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.courier) {
        setError(json.error || "Не удалось добавить курьера");
        return;
      }
      setCouriers((prev) => [...prev, json.courier]);
      if (json.invitation) setInvitationLinks(prev => ({ ...prev, [json.courier.id]: json.invitation }));
      setNewName("");
      setNewPhone("+7 ");
      setAddModalOpen(false);
      showToast(`Курьер ${json.courier.name} добавлен!`);
    } catch {
      setError("Ошибка сети");
    } finally {
      setCreatingCourier(false);
    }
  };

  const handleCourierAccess = async (
    courier: CourierRecord,
    action: "issue_invite" | "revoke_invite" | "reset_binding" | "confirm_invite" | "toggle_active"
  ) => {
    if (!accessToken || courierAuthBusy) return;
    if (action === "reset_binding" && !window.confirm("Сбросить Telegram и завершить все сеансы этого курьера?")) return;
    const confirmationCode = action === "confirm_invite"
      ? window.prompt(`Введите код, полученный лично от курьера ${courier.name} по известному вам номеру. Не подтверждайте незнакомого отправителя.`)
      : undefined;
    if (action === "confirm_invite" && !confirmationCode) return;
    setCourierAuthBusy(courier.id);
    setError("");
    try {
      const res = await fetch("/api/dashboard/couriers", {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${accessToken}` },
        body: JSON.stringify({
          courierId: courier.id,
          action: action === "toggle_active" ? undefined : action,
          is_active: action === "toggle_active" ? !courier.is_active : undefined,
          confirmationCode,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error || "Не удалось обновить доступ курьера");
        return;
      }
      setInvitationLinks(prev => {
        const next = { ...prev };
        delete next[courier.id];
        if (json.invitation) next[courier.id] = json.invitation;
        return next;
      });
      showToast(action === "confirm_invite" ? "Telegram подтверждён" : "Доступ курьера обновлён");
      await loadDeliveryHub(accessToken, true);
    } catch {
      setError("Ошибка сети при изменении доступа");
    } finally {
      setCourierAuthBusy(null);
    }
  };

  const handleDeleteCourier = async (courierId: string, name: string) => {
    if (!accessToken) return;
    if (!window.confirm(`Удалить курьера «${name}»?`)) return;
    const res = await fetch(
      `/api/dashboard/couriers?courierId=${encodeURIComponent(courierId)}`,
      {
        method: "DELETE",
        headers: { Authorization: `Bearer ${accessToken}` },
      }
    );
    if (res.ok) {
      setCouriers((prev) => prev.filter((c) => c.id !== courierId));
      showToast(`Курьер ${name} удалён`);
    }
  };

  const saveDispatchPreferences = async () => {
    if (!accessToken) return;
    setSavingSettings(true);
    setError("");
    try {
      const res = await fetch("/api/dashboard/couriers", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${accessToken}` },
        body: JSON.stringify({
          action: "save_dispatch_preferences",
          courier_dispatch_mode: dispatchMode,
          courier_default_payout: Number(defaultPayout),
        }),
      });
      if (!res.ok) throw Error();
      showToast("Настройки курьеров сохранены");
    } catch {
      setError("Не удалось сохранить настройки курьеров");
    } finally {
      setSavingSettings(false);
    }
  };

  const activeDeliveries = useMemo(() => deliveries.filter(d =>
    ["queued", "request_sent", "courier_found", "picked_up"].includes(d.status)
  ), [deliveries]);
  const assigned = activeDeliveries.filter(d => !pendingOrders.some(o => o.reassignDeliveryId === d.id));
  const displayed = statusFilter === "delivered" ? deliveries.filter(d => d.status === "delivered") : assigned;
  const pickupPoints = useMemo(() => [
    ...pendingOrders.flatMap(order => order.order_pickup ? [order.order_pickup] : []),
    ...activeDeliveries.map(d => ({ lat: d.pickup_lat ?? d.order_pickup?.lat ?? null,
      lng: d.pickup_lng ?? d.order_pickup?.lng ?? null, address: d.pickup_address })),
  ], [pendingOrders, activeDeliveries]);
  const source = (o: Attribution) =>
    apps.find(a => a.id === o.delivery_app)?.name ||
    (o.delivery_source === "tiyin_pay" ? "TIYIN PAY" : "Заказ бизнеса");

  if (loading) {
    return <Loading label="Загружаем TIYIN Доставку…" />;
  }

  if (!accessToken && !preview) {
    return (
      <div className="min-h-dvh bg-tiyin-bg flex items-center justify-center p-4">
        <div className="max-w-sm w-full ui-panel p-6 text-center space-y-3">
          <div className="text-lg font-bold text-tiyin-ink">TIYIN Доставка</div>
          <p className="text-xs text-tiyin-muted">
            Войдите в кабинет бизнеса TIYIN OS, чтобы управлять курьерами и доставками.
          </p>
          <Link
            href="/auth?returnTo=/delivery"
            className="inline-block w-full py-3 rounded-2xl bg-[#1D1D1F] text-white text-xs font-bold"
          >
            Войти в кабинет
          </Link>
        </div>
      </div>
    );
  }

  const onlineCouriers = couriers.filter((c) => c.is_online && c.is_active);
  const originUrl =
    typeof window !== "undefined" ? window.location.origin : "https://tiyin.kz";

  const nowMs = Date.now();
  const todayPrefix = new Date().toISOString().slice(0, 10);
  const filteredHistory = deliveries.filter((d) => {
    if (payrollCourierId !== "all" && d.courier_id !== payrollCourierId) return false;
    const timestamp = d.delivered_at || d.created_at;
    if (payrollPeriod === "today") return String(timestamp).startsWith(todayPrefix);
    if (payrollPeriod === "7d") return nowMs - new Date(timestamp).getTime() <= 7 * 86400 * 1000;
    if (payrollPeriod === "30d") return nowMs - new Date(timestamp).getTime() <= 30 * 86400 * 1000;
    return true;
  });
  const completedHistory = filteredHistory.filter((d) => d.status === "delivered");
  const totalPayroll = payrollCourierId === "all" && payrollPeriod === "all" && overview
    ? overview.payroll
    : completedHistory.reduce((sum, d) => sum + Number(d.courier_payout || 0), 0);

  return (
    <div className="tiyin-business min-h-screen pb-24" onSubmitCapture={preview ? event => {
      event.preventDefault();
      event.stopPropagation();
      showToast("Демонстрационный режим · данные не отправлены");
    } : undefined} onClickCapture={preview ? event => {
      const link = (event.target as HTMLElement).closest<HTMLAnchorElement>("a[href]");
      if (link && !link.pathname.startsWith("/design-system/business-preview")) {
        event.preventDefault();
        event.stopPropagation();
      }
    } : undefined}>
      {/* CLEAN APP HEADER */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-xl border-b border-[#E5E5EA] px-4 py-3">
        <div className="max-w-4xl mx-auto flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <Link
              href={preview ? "/design-system/business-preview?tab=settings" : "/dashboard?tab=settings"}
              title="Назад в настройки кабинета"
              className="w-9 h-9 rounded-full bg-tiyin-bg hover:bg-[#EBEBF0] flex items-center justify-center shrink-0"
            >
              <ArrowLeft className="w-4 h-4" />
            </Link>
            <div className="w-9 h-9 rounded-2xl bg-[#101114] text-white flex items-center justify-center shrink-0">
              <Bike className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h1 className="font-semibold text-base truncate">
                TIYIN Доставка
              </h1>
              <div className="text-[11px] text-tiyin-muted truncate">
                {businessName} · г. {selectedCity}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {!isStandalone && (
              <button
                type="button"
                onClick={handleInstallPwa}
                className="px-3 py-1.5 rounded-full bg-[#1D1D1F] text-white text-[11px] font-bold inline-flex items-center gap-1.5"
              >
                <Download className="w-3.5 h-3.5 text-[#34C759]" />
                <span>PWA</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => loadDeliveryHub(accessToken, false)}
              className="w-9 h-9 rounded-full bg-tiyin-bg flex items-center justify-center"
              title="Обновить"
            >
              <RefreshCw className={`w-4 h-4 ${refreshing ? "animate-spin" : ""}`} />
            </button>
          </div>
        </div>
      </header>

      {showIosPwaTip && (
        <div className="max-w-2xl mx-auto px-4 pt-3">
          <div className="rounded-2xl bg-[#1D1D1F] text-white p-3.5 text-xs flex items-start justify-between gap-3">
            <div className="space-y-1">
              <div className="font-bold">Установите «TIYIN Доставка» как приложение:</div>
              <div className="text-white/80">
                Нажмите <strong>«Поделиться»</strong> внизу экрана (или меню <strong>⋮</strong> в Chrome) и выберите <strong>«На экран «Домой»»</strong>.
              </div>
            </div>
            <button type="button" onClick={() => setShowIosPwaTip(false)}>
              <X className="w-4 h-4 text-white/60" />
            </button>
          </div>
        </div>
      )}

      {toast && (
        <div className="fixed top-16 inset-x-0 z-50 flex justify-center px-4 pointer-events-none">
          <div className="bg-[#1D1D1F] text-white text-xs font-bold px-4 py-2.5 rounded-full shadow-lg">
            {toast}
          </div>
        </div>
      )}

      <main className="tb-content max-w-4xl mx-auto px-4 pt-4 space-y-4">
        {preview && <p className="tb-preview-label">Предпросмотр · демонстрационные данные</p>}
        {error && (
          <div className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-2xl px-4 py-3">
            {error}
          </div>
        )}

        {/* =============================================================== */}
        {/* TAB 1: DISPATCHER (LIVE MAP + UNASSIGNED + ACTIVE DELIVERIES)   */}
        {/* =============================================================== */}
        {activeTab === "home" && (
          <div className="tb-stack">
            <Metrics items={[
              { label: "Ожидают назначения", value: overview?.pending ?? pendingOrders.length },
              { label: "В работе", value: overview?.active ?? activeDeliveries.length },
              { label: "Доставлено", value: overview?.delivered ?? deliveries.filter(d => d.status === "delivered").length },
              { label: "Курьеры на смене", value: onlineCouriers.length },
            ]} />
            <Card><MenuRow icon={<Wallet />} title="Расчёт зарплаты курьеров"
              description={formatKZT(overview?.payroll ?? totalPayroll)}
              onClick={() => { setPayrollOpen(true); setActiveTab("manage"); }} /></Card>
            <Card><MenuRow icon={<Package />} title="Подключённые приложения и сервисы"
              description={apps.filter(a => a.connected).map(a => a.name).join(", ") || "Приложения пока не подключены"}
              onClick={() => { setPayrollOpen(false); setActiveTab("manage"); }} /></Card>
          </div>
        )}

        {activeTab === "dispatch" && (
          <div className="space-y-4">
            <div className="tb-panel flex flex-wrap gap-3">
              <label className="am-field">Источник заказа
                <select aria-label="Источник заказа" className="ta-input" value={scope} onChange={e => {
                  ++requests.current;
                  selectedScope.current = e.target.value;
                  setScope(e.target.value); setPickerOrderId(null); setDeliveries([]); setPendingOrders([]); setError("");
                }}>
                  <option value="">Все сервисы</option>
                  {apps.map(app => <option key={app.id} value={app.id}>{app.name}</option>)}
                </select>
              </label>
              <label className="am-field">Статус
                <select aria-label="Статус" className="ta-input" value={statusFilter} onChange={e => setStatusFilter(e.target.value)}>
                  <option value="all">Все активные</option><option value="pending">Ожидают назначения</option>
                  <option value="active">В работе</option><option value="delivered">Доставлено</option>
                </select>
              </label>
            </div>
            {preview ? <div className="tb-card"><strong>Карта доставок · Алматы</strong><p className="tb-muted">Рабочая карта использует координаты заказов и курьеров.</p></div> : <DeliveryMap
              pickupLat={Number(pickupLat) || getCityGeoPreset(selectedCity).lat}
              pickupLng={Number(pickupLng) || getCityGeoPreset(selectedCity).lng}
              cityLabel={scope ? "" : selectedCity}
              couriers={couriers}
              pickupPoints={pickupPoints}
              activeDeliveries={activeDeliveries}
            />}

            <div className="ui-stats ui-panel">
              <div className="text-center">
                <div className="text-[11px] text-tiyin-muted">Ждут курьера</div>
                <div className="text-lg font-extrabold text-tiyin-ink">
                  {pendingOrders.length}
                </div>
              </div>
              <div className="text-center">
                <div className="text-[11px] text-tiyin-muted">В пути</div>
                <div className="text-lg font-extrabold text-[#0071E3]">
                  {activeDeliveries.length}
                </div>
              </div>
              <div className="text-center">
                <div className="text-[11px] text-tiyin-muted">На смене</div>
                <div className="text-lg font-extrabold text-[#248A3D]">
                  {onlineCouriers.length} / {couriers.length}
                </div>
              </div>
            </div>

            {(statusFilter === "all" || statusFilter === "pending") && (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-extrabold text-tiyin-ink">
                  Ждут назначения курьера ({pendingOrders.length})
                </h2>
                {couriers.length === 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setActiveTab("couriers");
                      setAddModalOpen(true);
                    }}
                    className="text-xs font-bold text-[#0071E3] hover:underline"
                  >
                    + Добавить курьера
                  </button>
                )}
              </div>

              {pendingOrders.length === 0 ? (
                <div className="tb-panel text-center text-xs text-tiyin-muted">
                  Все заказы на доставку уже распределены между курьерами.
                </div>
              ) : (
                pendingOrders.map((ord) => {
                  const busy = assigningOrderId === ord.id;
                  const ranked = ranking?.orderId === ord.id ? ranking.suggestions : [];
                  const priority = new Map(ranked.map((entry, index) => [entry.courier.id, index]));
                  const sortedCouriers = couriers.filter(c => c.is_active && c.courier_verified_at).sort(
                    (a, b) => (priority.get(a.id) ?? Infinity) - (priority.get(b.id) ?? Infinity) ||
                      Number(b.is_online) - Number(a.is_online)
                  );
                  return (
                    <div
                      key={ord.reassignDeliveryId || ord.id}
                      className="tb-panel space-y-3"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-extrabold text-sm text-tiyin-ink">
                              {ord.order_code}
                            </span>
                            <span className="tb-muted">{source(ord)}</span>
                            {ord.reassignDeliveryId && <span className="text-xs font-bold text-amber-700">Нужно переназначить</span>}
                            <span
                              className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                ord.payment_status === "paid"
                                  ? "bg-emerald-50 text-emerald-700"
                                  : "bg-amber-50 text-amber-800"
                              }`}
                            >
                              {ord.payment_status === "paid" ? "Оплачено" : ord.payment_method}
                            </span>
                          </div>
                          <div className="text-xs text-[#424245] mt-1">
                            📍 <strong>{ord.delivery_address || "Адрес не указан"}</strong>
                            <div className="tb-muted">Забрать: {ord.order_pickup?.address || "Точка бизнеса"}</div>
                          </div>
                          <div className="text-[11px] text-tiyin-muted mt-0.5">
                            {ord.client_name} • {ord.client_phone} · {formatKZT(ord.total_price)}
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() => setActiveTrackCode(ord.order_code || ord.id)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full bg-tiyin-bg hover:bg-[#EBEBF0] text-[11px] font-bold text-tiyin-ink shrink-0"
                          title="Открыть живой трекинг прямо здесь"
                        >
                          <Navigation className="w-3 h-3 text-[#0071E3]" />
                          <span>Трекинг</span>
                        </button>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        {sortedCouriers.length > 0 && (
                          <>
                            {!ord.handoffRequired && (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => handleAssignCourier(ord.id, undefined, true, ord.reassignDeliveryId, ord.handoffRequired)}
                                className="px-4 py-2 rounded-full bg-[#34C759] hover:bg-[#2DB24E] text-white text-xs font-extrabold inline-flex items-center gap-1.5 transition disabled:opacity-50"
                              >
                                {busy ? (
                                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                ) : (
                                  <Sparkles className="w-3.5 h-3.5" />
                                )}
                                <span>Назначить оптимального</span>
                              </button>
                            )}

                            <button
                              type="button"
                              onClick={() => { void toggleCourierPicker(ord.id); }}
                              className="px-3.5 py-2 rounded-full bg-tiyin-bg hover:bg-[#EBEBF0] text-xs font-bold text-tiyin-ink"
                            >
                              Выбрать курьера ▾
                            </button>
                          </>
                        )}

                      </div>

                      {pickerOrderId === ord.id && (
                        <div className="pt-2 border-t border-[#F5F5F7] space-y-1.5">
                          {sortedCouriers.map((c) => {
                            const suggestion = ranked[priority.get(c.id) ?? -1];
                            return <button
                              key={c.id}
                              type="button"
                              disabled={busy}
                              onClick={() => handleAssignCourier(ord.id, c.id, false, ord.reassignDeliveryId, ord.handoffRequired)}
                              className="w-full px-3 py-2 rounded-xl bg-tiyin-bg hover:bg-emerald-50 flex items-center justify-between text-xs font-bold"
                            >
                              <span className="flex items-center gap-2">
                                <span
                                  className={`w-2 h-2 rounded-full ${
                                    c.is_online ? "bg-[#34C759]" : "bg-slate-400"
                                  }`}
                                />
                                <span>
                                  {c.name} ({TRANSPORT_BADGE[c.transport_type] || "Авто"})
                                  {suggestion && <span className="tb-muted block">
                                    {suggestion.activeOrdersCount} / {c.max_concurrent_orders} · {suggestion.zoneMatched ? "В зоне" : "Вне зоны"}
                                  </span>}
                                </span>
                              </span>
                              <span className="text-[#248A3D]">Назначить →</span>
                            </button>;
                          })}
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>

            )}
            {(statusFilter === "active" || statusFilter === "delivered") && displayed.length === 0 &&
              <div className="tb-panel text-sm tb-muted">Заказов с таким статусом пока нет.</div>}
            {/* 2. ACTIVE DELIVERIES IN PROGRESS + LIVE CUSTOMER TRACKING CONTROLS */}
            {statusFilter !== "pending" && displayed.length > 0 && (
              <div className="space-y-2.5">
                <h2 className="text-sm font-extrabold text-tiyin-ink">
                  {statusFilter === "delivered" ? "Доставлено" : "В работе"} ({displayed.length})
                </h2>
                {displayed.map((d) => {
                  const trackCode = d.order_id || d.id;
                  const trackPath = `/track/${encodeURIComponent(trackCode)}?shop=${encodeURIComponent(businessSlug)}`;
                  const fullTrackUrl = `${originUrl}${trackPath}`;
                  const clientWaDigits = (d.order?.client_phone || "").replace(/\D/g, "");
                  const clientWaText = encodeURIComponent(
                    `Здравствуйте${d.order?.client_name ? `, ${d.order.client_name}` : ""}! Ваш заказ ${d.order?.order_code || ""} передан в доставку. Следить за курьером на карте: ${fullTrackUrl}`
                  );

                  return (
                    <div
                      key={d.id}
                      className="tb-panel space-y-2.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-extrabold text-sm">
                            {d.order?.order_code || "Заказ"}
                          </span>
                          <span className="tb-muted">{source(d)}</span>
                          <span className="px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 text-[11px] font-bold">
                            {d.status === "delivered" ? `Доставлен · ${d.courier_name}` : d.status === "picked_up"
                              ? `🟢 Забрал, везёт · ${d.courier_name}`
                              : d.status === "courier_found"
                              ? `🟢 Курьер принял · ${d.courier_name}`
                              : `🟢 Ожидает принятия · ${d.courier_name}`}
                          </span>
                        </div>
                        {d.courier_phone && (
                          <a
                            href={`tel:${d.courier_phone.replace(/[^\d+]/g, "")}`}
                            className="p-2 rounded-full bg-tiyin-bg text-tiyin-ink"
                            title="Позвонить курьеру"
                          >
                            <Phone className="w-3.5 h-3.5" />
                          </a>
                        )}
                      </div>

                      <div className="text-xs text-[#424245]">
                        <div>Забрать: {d.pickup_address || "Точка бизнеса"}</div>
                        📍 Куда: <strong>{d.dropoff_address}</strong>
                        {d.distance_km ? ` (~${d.distance_km} км)` : ""}
                      </div>

                      {standToken && d.courier_id && ["request_sent","courier_found","picked_up"].includes(d.status) && (
                        <button type="button" className="tb-link" onClick={() => {
                          void advanceTestDelivery(d.id, d.status === "request_sent" ? "accept" : d.status === "courier_found" ? "pickup" : "deliver");
                        }}>{d.status === "request_sent" ? "Тест · принять" : d.status === "courier_found" ? "Тест · забрать" : "Тест · доставить"}</button>
                      )}
                      {/* Кнопки живого трекинга и отправки клиенту */}
                      <div className="flex flex-wrap items-center gap-2 pt-1.5 border-t border-[#F5F5F7]">
                        <button
                          type="button"
                          onClick={() => setActiveTrackCode(d.order?.order_code || trackCode)}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-[#1D1D1F] hover:bg-neutral-800 text-white text-xs font-bold transition"
                        >
                          <Navigation className="w-3.5 h-3.5 text-[#34C759]" />
                          <span>Открыть трекинг</span>
                        </button>

                        {clientWaDigits && (
                          <a
                            href={`https://wa.me/${clientWaDigits}?text=${clientWaText}`}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-[#25D366] hover:bg-[#20BD5A] text-white text-xs font-bold transition"
                          >
                            <MessageCircle className="w-3.5 h-3.5" />
                            <span>Отправить клиенту</span>
                          </a>
                        )}

                        <button
                          type="button"
                          onClick={() => {
                            navigator.clipboard.writeText(fullTrackUrl);
                            setCopiedId(`track_${d.id}`);
                            setTimeout(() => setCopiedId(null), 2000);
                          }}
                          className="inline-flex items-center gap-1 px-3 py-2 rounded-full bg-tiyin-bg hover:bg-[#EBEBF0] text-xs font-bold text-tiyin-ink"
                        >
                          {copiedId === `track_${d.id}` ? (
                            <>
                              <Check className="w-3.5 h-3.5 text-[#34C759]" />
                              <span className="text-[#248A3D]">Скопировано</span>
                            </>
                          ) : (
                            <>
                              <Copy className="w-3.5 h-3.5" />
                              <span>Ссылка</span>
                            </>
                          )}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* =============================================================== */}
        {/* TAB 2: COURIERS TEAM & INVITES                                  */}
        {/* =============================================================== */}
        {activeTab === "couriers" && (
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-extrabold">Курьеры ({couriers.length})</h2>
                <p className="text-xs text-tiyin-muted">
                  Отправьте курьеру ссылку — он откроет свой кабинет с картой на телефоне
                </p>
              </div>
              <button
                type="button"
                onClick={() => setAddModalOpen(true)}
                aria-label="Добавить курьера"
                className="tb-primary inline-flex items-center gap-1.5 shrink-0"
              >
                <Plus className="w-4 h-4" />
                <span>Добавить</span>
              </button>
            </div>

            {couriers.length === 0 ? (
              <div className="tb-panel text-center space-y-3">
                <Bike className="w-10 h-10 text-slate-300 mx-auto" />
                <div className="text-sm font-bold">Курьеров пока нет</div>
                <p className="text-xs text-tiyin-muted max-w-xs mx-auto">
                  Добавьте своих курьеров, укажите их транспорт и отправьте приглашение в WhatsApp или Telegram.
                </p>
                <button
                  type="button"
                  onClick={() => setAddModalOpen(true)}
                  className="px-5 py-2.5 rounded-full bg-[#34C759] text-white text-xs font-extrabold"
                >
                  + Добавить первого курьера
                </button>
              </div>
            ) : (
              <div className="space-y-3">
                {couriers.map((c) => {
                  const expiresAt = c.courier_invite_expires_at ? Date.parse(c.courier_invite_expires_at) : 0;
                  const invitationActive = expiresAt > Date.now();
                  const pending = c.courier_confirmation_pending && invitationActive;
                  const tgBotInviteLink = c.is_active && invitationActive && !c.courier_verified_at && !pending
                    ? invitationLinks[c.id] : undefined;
                  const waText = encodeURIComponent(
                    `Привет, ${c.name}! Подключайся курьером к «${businessName}» (${selectedCity}). Открой бота в Telegram, нажми Start и сообщи мне код подтверждения: ${tgBotInviteLink}`
                  );
                  const waDigits = c.phone.replace(/\D/g, "");
                  return (
                    <div
                      key={c.id}
                      className="tb-panel space-y-3"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="flex items-center gap-2 flex-wrap">
                            <span
                              className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                                c.is_online
                                  ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                                  : "bg-tiyin-bg text-tiyin-muted"
                              }`}
                            >
                              <span
                                className={`w-1.5 h-1.5 rounded-full ${
                                  c.is_online ? "bg-[#34C759]" : "bg-[#86868B]"
                                }`}
                              />
                              {c.is_online ? "На смене" : "Не на смене"}
                            </span>
                            <span className="font-extrabold text-sm">{c.name}</span>
                            <span className="px-2 py-0.5 rounded-md bg-tiyin-bg text-xs font-semibold">
                              {TRANSPORT_BADGE[c.transport_type] || "🚗 Авто"}
                            </span>
                          </div>
                          <div className="text-xs text-tiyin-muted mt-1 flex flex-wrap gap-x-3 gap-y-1">
                            <span>{c.phone}</span>
                            <span>Зона: {c.work_zone}</span>
                            <span>График: {c.work_schedule}</span>
                            <span>Ставка: {formatKZT(c.payout_per_delivery)}</span>
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() => handleDeleteCourier(c.id, c.name)}
                          className="p-2 rounded-full text-tiyin-muted hover:text-red-600 hover:bg-red-50"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="font-semibold">
                          {!c.is_active ? "Доступ отключён" : c.courier_verified_at ? "Telegram подтверждён"
                            : pending ? "Ожидает подтверждения"
                            : invitationActive ? "Приглашение активно" : "Требуется приглашение"}
                        </span>
                        {c.is_active && pending && (
                          <button type="button" disabled={Boolean(courierAuthBusy)}
                            onClick={() => handleCourierAccess(c, "confirm_invite")}
                            className="px-3 py-1.5 rounded-xl bg-emerald-50 font-bold">Подтвердить код</button>
                        )}
                        {c.is_active && !c.courier_verified_at && (
                          <button type="button" disabled={Boolean(courierAuthBusy)}
                            onClick={() => handleCourierAccess(c, "issue_invite")}
                            className="px-3 py-1.5 rounded-xl bg-tiyin-bg font-bold">
                            {invitationActive ? "Выдать новое приглашение" : "Выдать приглашение"}
                          </button>
                        )}
                        {invitationActive && (
                          <button type="button" disabled={Boolean(courierAuthBusy)}
                            onClick={() => handleCourierAccess(c, "revoke_invite")}
                            className="px-3 py-1.5 rounded-xl bg-tiyin-bg font-bold">Отозвать приглашение</button>
                        )}
                        {c.courier_verified_at && (
                          <button type="button" disabled={Boolean(courierAuthBusy)}
                            onClick={() => handleCourierAccess(c, "reset_binding")}
                            className="px-3 py-1.5 rounded-xl bg-tiyin-bg font-bold">Сбросить Telegram</button>
                        )}
                        <button type="button" disabled={Boolean(courierAuthBusy)}
                          onClick={() => handleCourierAccess(c, "toggle_active")}
                          className="px-3 py-1.5 rounded-xl bg-tiyin-bg font-bold">
                          {c.is_active ? "Отключить доступ" : "Включить доступ"}
                        </button>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#F5F5F7]">
                        <div className="text-xs text-[#424245]">
                          Доставок: <strong>{c.completed_count}</strong> • Заработано:{" "}
                          <strong className="text-[#248A3D]">{formatKZT(c.total_earned)}</strong>
                        </div>

                        {tgBotInviteLink && (
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              navigator.clipboard.writeText(tgBotInviteLink);
                              setCopiedId(c.id);
                              setTimeout(() => setCopiedId(null), 2000);
                            }}
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-tiyin-bg hover:bg-[#EBEBF0] text-xs font-bold"
                          >
                            {copiedId === c.id ? (
                              <>
                                <Check className="w-3.5 h-3.5 text-[#34C759]" />
                                <span className="text-[#248A3D]">Скопировано</span>
                              </>
                            ) : (
                              <>
                                <Copy className="w-3.5 h-3.5" />
                                <span>Ссылка в бот</span>
                              </>
                            )}
                          </button>

                          <a
                            href={`https://wa.me/${waDigits}?text=${waText}`}
                            target="_blank"
                            rel="noreferrer"
                            className="px-3 py-1.5 rounded-xl bg-[#25D366] text-white text-xs font-bold"
                          >
                            WhatsApp
                          </a>
                        </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* =============================================================== */}
        {/* TAB 3: PAYROLL LEDGER & CITY / POINT A / AUTODISPATCH SETTINGS  */}
        {/* =============================================================== */}
        {activeTab === "manage" && (
          <div className="space-y-5">
            <Card>
              <h2 className="tb-title">Подключённые приложения и сервисы</h2>
              {apps.filter(app => app.connected).map(app => <MenuRow key={app.id} title={app.name}
                icon={<Package />} onClick={() => { setConnect(false); setEditingApp(app.id); }} />)}
              <PrimaryButton disabled={configBusy} onClick={() => { setEditingApp(""); setConnect(!connect); }}>Подключить</PrimaryButton>
              {connect && (apps.some(app => !app.connected) ? apps.filter(app => !app.connected)
                .map(app => <MenuRow key={app.id} title={app.name} icon={<Plus />}
                  onClick={() => { setConnect(false); setEditingApp(app.id); }} />)
                : <p className="tb-muted">Все доступные приложения уже подключены.</p>)}
            </Card>
            {editingApp && <Card><AppManagement key={editingApp} section="delivery" business={businessId}
              id={editingApp} accessToken={accessToken} connectCourier={apps.find(a => a.id === editingApp)?.connected === false}
              lock={setConfigBusy} done={() => { setEditingApp(""); void loadDeliveryHub(accessToken, true); }} /></Card>}
            <Card><MenuRow icon={<Wallet />} title="Расчёт зарплаты" onClick={() => setPayrollOpen(!payrollOpen)} /></Card>
            {payrollOpen && <div className="tb-panel space-y-4">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="font-extrabold text-base">Расчёт зарплаты курьерам</div>
                <select
                  value={payrollCourierId}
                  onChange={(e) => setPayrollCourierId(e.target.value)}
                  className="px-3 py-1.5 rounded-xl border border-[#E5E5EA] text-xs font-bold bg-tiyin-bg"
                >
                  <option value="all">Все курьеры</option>
                  {couriers.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {[
                  { id: "today" as const, label: "Сегодня" },
                  { id: "7d" as const, label: "7 дней" },
                  { id: "30d" as const, label: "30 дней" },
                  { id: "all" as const, label: "Всё время" },
                ].map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setPayrollPeriod(p.id)}
                    className={`px-3 py-1.5 rounded-full text-xs font-bold ${
                      payrollPeriod === p.id
                        ? "bg-[#1D1D1F] text-white"
                        : "bg-tiyin-bg text-[#424245]"
                    }`}
                  >
                    {p.label}
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div className="p-3.5 rounded-2xl bg-tiyin-bg">
                  <div className="text-[11px] text-tiyin-muted">Доставлено заказов</div>
                  <div className="text-xl font-extrabold mt-0.5">
                    {unifiedReady ? payrollResult?.count ?? "—" : completedHistory.length}
                  </div>
                </div>
                <div className="p-3.5 rounded-2xl bg-[#34C759]/10">
                  <div className="text-[11px] text-[#248A3D]">К выплате курьерам</div>
                  <div className="text-xl font-extrabold text-[#248A3D] mt-0.5">
                    {unifiedReady ? (payrollResult ? formatKZT(payrollResult.total) : "—") : formatKZT(totalPayroll)}
                  </div>
                </div>
              </div>

              {unifiedReady && payrollResult === undefined && <p role="status">Рассчитываем выплаты…</p>}
              {unifiedReady && payrollResult === null && <p role="alert">Сумма выплат недоступна.</p>}
              {completedHistory.length > 0 && <p className="tb-muted">Последние доставки</p>}
              {completedHistory.length > 0 && (
                <div className="divide-y divide-[#F5F5F7] border border-[#E5E5EA] rounded-2xl overflow-hidden">
                  {completedHistory.slice(0, 30).map((d) => (
                    <div key={d.id} className="p-3 text-xs space-y-1">
                      <div className="flex items-center justify-between font-bold">
                        <span>
                          {d.order?.order_code || "Заказ"} · {d.courier_name}
                        </span>
                        <span className="text-[#248A3D]">{formatKZT(d.courier_payout)}</span>
                      </div>
                      <div className="text-[11px] text-tiyin-muted truncate">
                        {d.pickup_address} → {d.dropoff_address}
                      </div>
                      <div className="text-[10px] text-tiyin-muted">
                        {formatDate(d.delivered_at || d.created_at)}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>}

            <div className="tb-panel space-y-4">
              <div className="font-extrabold text-base">
                Общие настройки курьеров
              </div>

              <div className="grid sm:grid-cols-2 gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => setDispatchMode("manual")}
                  className={`p-3 rounded-2xl border-2 text-left ${
                    dispatchMode === "manual"
                      ? "border-[#1D1D1F] bg-tiyin-bg"
                      : "border-[#E5E5EA]"
                  }`}
                >
                  <div className="text-xs font-extrabold">🎯 Умная подсказка</div>
                  <div className="text-[11px] text-tiyin-muted mt-0.5">
                    Назначаете кнопкой, система подсказывает ближайшего свободного курьера
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setDispatchMode("auto")}
                  className={`p-3 rounded-2xl border-2 text-left ${
                    dispatchMode === "auto"
                      ? "border-[#34C759] bg-[#34C759]/10"
                      : "border-[#E5E5EA]"
                  }`}
                >
                  <div className="text-xs font-extrabold">⚡ Полный автопилот</div>
                  <div className="text-[11px] text-tiyin-muted mt-0.5">
                    Заказы сами распределяются между свободными курьерами на смене
                  </div>
                </button>
              </div>

              <div>
                <label className="block text-xs font-bold mb-1">
                  Ставка курьеру по умолчанию (₸ за доставку)
                </label>
                <input
                  type="number"
                  min={0}
                  value={defaultPayout}
                  onChange={(e) => setDefaultPayout(e.target.value)}
                  className="w-40 px-3.5 py-2.5 rounded-xl bg-tiyin-bg border border-[#E5E5EA] text-sm font-bold"
                />
              </div>

              <button
                type="button"
                disabled={savingSettings}
                onClick={saveDispatchPreferences}
                className="w-full py-3.5 rounded-2xl bg-[#1D1D1F] text-white text-sm font-bold flex items-center justify-center gap-2"
              >
                <Save className="w-4 h-4" />
                <span>{savingSettings ? "Сохраняем..." : "Сохранить настройки"}</span>
              </button>
            </div>
          </div>
        )}
      </main>

      {/* ADD COURIER MODAL */}
      {addModalOpen && (
        <div
          onClick={() => setAddModalOpen(false)}
          className="fixed inset-0 z-50 bg-black/45 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleCreateCourier}
            role="dialog" aria-modal="true" aria-label="Добавить курьера"
            className="tb-dialog w-full sm:max-w-md p-4 space-y-4 overflow-y-auto"
          >
            <div className="flex items-center justify-between">
              <div className="font-extrabold text-base">
                Добавить курьера ({selectedCity})
              </div>
              <button
                type="button"
                onClick={() => setAddModalOpen(false)}
                aria-label="Закрыть"
                className="p-1.5 rounded-full bg-tiyin-bg"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-xs font-bold mb-1">Имя</label>
                <input
                  type="text"
                  required
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="Ерлан"
                  className="w-full px-3 py-2.5 rounded-xl bg-tiyin-bg border border-[#E5E5EA] text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-bold mb-1">Телефон</label>
                <input
                  type="tel"
                  required
                  value={newPhone}
                  onChange={(e) => setNewPhone(e.target.value)}
                  placeholder="+7 707 123 45 67"
                  className="w-full px-3 py-2.5 rounded-xl bg-tiyin-bg border border-[#E5E5EA] text-sm"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold mb-1.5">Транспорт</label>
              <div className="grid grid-cols-2 gap-2">
                {TRANSPORT_OPTIONS.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() =>
                      setNewTransport(t.id as "car" | "moto" | "bicycle" | "foot")
                    }
                    className={`py-2 px-3 rounded-xl text-xs font-bold border ${
                      newTransport === t.id
                        ? "bg-[#1D1D1F] text-white border-[#1D1D1F]"
                        : "bg-tiyin-bg border-[#E5E5EA]"
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className="block text-[11px] font-bold mb-1">Рабочая зона</label>
                <input
                  type="text"
                  value={newZone}
                  onChange={(e) => setNewZone(e.target.value)}
                  className="w-full px-2.5 py-2 rounded-xl bg-tiyin-bg border border-[#E5E5EA] text-xs"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold mb-1">График</label>
                <input
                  type="text"
                  value={newSchedule}
                  onChange={(e) => setNewSchedule(e.target.value)}
                  className="w-full px-2.5 py-2 rounded-xl bg-tiyin-bg border border-[#E5E5EA] text-xs"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold mb-1">Оплата (₸)</label>
                <input
                  type="number"
                  min={0}
                  value={newPayout}
                  onChange={(e) => setNewPayout(e.target.value)}
                  className="w-full px-2.5 py-2 rounded-xl bg-tiyin-bg border border-[#E5E5EA] text-xs font-bold"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={creatingCourier}
              className="w-full py-3.5 rounded-2xl bg-[#34C759] text-white text-sm font-extrabold"
            >
              {creatingCourier ? "Создаём..." : "Сохранить и получить приглашение"}
            </button>
          </form>
        </div>
      )}

      {/* CLEAN 3-TAB MOBILE NAVIGATION BAR */}
      <Dock label="Доставка" current={activeTab} onSelect={id => {
        if (configBusy) return;
        if (id !== "dispatch" && scope) { ++requests.current; selectedScope.current = ""; setScope(""); setDeliveries([]); setPendingOrders([]); }
        setActiveTab(id);
      }}
        className="tb-module-nav" items={[
            { id: "home" as AppTab, label: "Главная", icon: Home },
            {
              id: "dispatch" as AppTab,
              label: "Диспетчерская",
              badge: pendingOrders.length,
              icon: Store,
            },
            {
              id: "couriers" as AppTab,
              label: "Курьеры",
              badge: onlineCouriers.length,
              icon: Users,
            },
            {
              id: "manage" as AppTab,
              label: "Управление",
              icon: Settings,
            },
          ].map(({icon: Icon, ...item}) => ({ ...item, icon: <Icon size={21} /> }))} />

      {activeTrackCode && (
        <LiveTrackingView
          code={activeTrackCode}
          shop={businessSlug}
          onClose={() => setActiveTrackCode(null)}
        />
      )}
    </div>
  );
}
