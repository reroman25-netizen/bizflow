"use client";
import { DeliveryMap } from "./DeliveryMap";
import { AppManagement } from "@/app/dashboard/AppManagement";
import { Card, MenuRow, PrimaryButton } from "@/components/business-ui";
import { BottomSheet } from "@/components/ui/BottomSheet";
import { Sheet } from "@/components/ui/Sheet";
import { DispatchOverview } from "./DispatchOverview";
import { DispatchOrders, DispatchSources, type DispatchOrderRow, type DispatchSource, type DispatchStatus } from "./DispatchOrders";
import type { DispatchOverview as OverviewData, DispatchPeriod } from "@/lib/deliveryDispatchOverview";
import "./dispatcher.css";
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
  ClipboardList,
  Settings,
  MessageCircle,
  Navigation,
  Package,
  Phone,
  Plus,
  RefreshCw,
  Save,
  Sparkles,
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
  delivery_fee?: number | null;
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
  order?: PendingOrderItem | null;
}

type AppTab = "dispatch" | "couriers" | "manage";

const paySource = { id: "tiyin_pay", name: "TIYIN PAY", tone: "pay" } satisfies DispatchSource;
const allSource = { id: "", name: "Все", tone: "all" } satisfies DispatchSource;
const statusNames: Record<string, string> = {
  queued: "Назначен", request_sent: "Ожидает принятия", courier_found: "Курьер принял",
  picked_up: "В пути", delivered: "Доставлен", failed: "Не доставлен", cancelled: "Отменён",
};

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
  const [statusFilter, setStatusFilter] = useState<DispatchStatus>("all");
  const [period, setPeriod] = useState<DispatchPeriod>("today");
  const [summary, setSummary] = useState<OverviewData>();
  const [summaryUnavailable, setSummaryUnavailable] = useState(false);
  const [summaryVersion, setSummaryVersion] = useState(0);
  const [logos, setLogos] = useState<Record<string, string>>({});
  const [hasPayOrders, setHasPayOrders] = useState(false);
  const [mapOpen, setMapOpen] = useState(false);
  const [detailKey, setDetailKey] = useState<string>();
  const [editingApp, setEditingApp] = useState("");
  const [configBusy, setConfigBusy] = useState(false);
  const [connect, setConnect] = useState(false);
  const [payrollOpen, setPayrollOpen] = useState(false);
  const requests = useRef(0);
  const selectedScope = useRef(initialApp);

  const [activeTab, setActiveTab] = useState<AppTab>("dispatch");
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
    canAcceptMore: boolean;
  }[] }>();
  const [pickerLoading, setPickerLoading] = useState(false);
  const [pickerError, setPickerError] = useState("");
  const rankRequest = useRef<AbortController | undefined>(undefined);
  const assignmentLock = useRef(false);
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
    if (!silent) { setRefreshing(true); setError(""); }
    const request = ++requests.current;
    try {
      const res = await fetch("/api/dashboard/couriers" + (scope && scope !== paySource.id ? "?app=" + encodeURIComponent(scope) : ""), {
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
        if (!scope || scope === paySource.id) {
          setHasPayOrders(Boolean(json.hasPayDelivery) || [...(json.pendingOrders ?? []), ...(json.deliveries ?? [])]
            .some(order => !order.delivery_app && order.delivery_source === paySource.id));
        }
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

  useEffect(() => {
    if (!accessToken || !businessId) return;
    const controller = new AbortController();
    void fetch("/api/dashboard/apps?action=list&logos=1", {
      signal: controller.signal, cache: "no-store",
      headers: { Authorization: `Bearer ${accessToken}`, "x-tiyin-business": businessId },
    }).then(async res => {
      if (!res.ok) return;
      const list: { id: string; logoUrl?: string }[] = await res.json();
      if (!controller.signal.aborted && Array.isArray(list)) {
        setLogos(Object.fromEntries(list.flatMap(app => app.logoUrl ? [[app.id, app.logoUrl]] : [])));
      }
    }).catch(() => {});
    return () => controller.abort();
  }, [accessToken, businessId]);

  useEffect(() => {
    if (!accessToken || activeTab !== "dispatch") return;
    const controller = new AbortController();
    const load = async () => {
      try {
        const res = await fetch("/api/dashboard/couriers?resource=dispatch-overview&period=" + period, {
          signal: controller.signal, cache: "no-store",
          headers: { Authorization: `Bearer ${accessToken}` },
        });
        if (!res.ok) throw Error();
        const result = await res.json();
        if (!controller.signal.aborted) {
          setSummary(result);
          setSummaryUnavailable(false);
        }
      } catch {
        if (!controller.signal.aborted) {
          setSummary(undefined);
          setSummaryUnavailable(true);
        }
      }
    };
    void load();
    const interval = window.setInterval(() => {
      if (document.visibilityState === "visible") void load();
    }, 60000);
    return () => { controller.abort(); window.clearInterval(interval); };
  }, [accessToken, activeTab, period, summaryVersion]);

  useEffect(() => () => rankRequest.current?.abort(), []);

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

  const closePicker = () => {
    if (assignmentLock.current) return;
    rankRequest.current?.abort();
    setPickerOrderId(null);
  };

  const openCourierPicker = async (orderId: string) => {
    rankRequest.current?.abort();
    setPickerOrderId(orderId);
    setRanking(undefined);
    setPickerError("");
    if (!accessToken) return;
    const controller = new AbortController();
    rankRequest.current = controller;
    setPickerLoading(true);
    try {
      const res = await fetch("/api/dashboard/couriers", {
        method: "POST", signal: controller.signal,
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${accessToken}` },
        body: JSON.stringify({ action: "rank_for_order", orderId }),
      });
      const data = await res.json();
      if (!res.ok || !Array.isArray(data.candidates)) throw Error();
      if (!controller.signal.aborted) setRanking({ orderId, suggestions: data.candidates });
    } catch {
      if (!controller.signal.aborted) setPickerError("Не удалось загрузить курьеров");
    } finally {
      if (!controller.signal.aborted) setPickerLoading(false);
    }
  };

  const handleAssignCourier = async (
    orderId: string,
    courierId?: string,
    autoPick = false,
    reassignDeliveryId?: string,
    handoffRequired = false
  ) => {
    if (!accessToken || assignmentLock.current) return;
    if (handoffRequired) {
      const target = couriers.find(courier => courier.id === courierId);
      if (!target || !window.confirm(`Подтвердите передачу уже забранного заказа курьеру «${target.name}».`)) return;
    }
    assignmentLock.current = true;
    setAssigningOrderId(orderId);
    setPickerError("");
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
        setPickerError(json.error || "Не удалось назначить курьера");
        return;
      }
      setPickerOrderId(null);
      setSummaryVersion(version => version + 1);
      showToast(
        json.delivery?.courier_name
          ? `Назначен курьер: ${json.delivery.courier_name}`
          : "Курьер назначен!"
      );
      await loadDeliveryHub(accessToken, true);
    } catch {
      setPickerError("Ошибка сети при назначении курьера");
    } finally {
      assignmentLock.current = false;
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
      setSummaryVersion(version => version + 1);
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

  const { scopedPending, scopedDeliveries } = useMemo(() => {
    const sourceMatches = (item: Attribution) => scope !== paySource.id ||
      (!item.delivery_app && item.delivery_source === paySource.id);
    return { scopedPending: pendingOrders.filter(sourceMatches), scopedDeliveries: deliveries.filter(sourceMatches) };
  }, [scope, pendingOrders, deliveries]);
  const appSources: DispatchSource[] = apps.map((app, index) => ({
    id: app.id, name: app.name, logoUrl: logos[app.id], tone: index % 2 ? "alt" : undefined,
  }));
  const sources = [allSource, ...appSources.filter(app => app.id === scope ||
    apps.some(record => record.id === app.id && record.connected)), ...(hasPayOrders || scope === paySource.id ? [paySource] : [])];
  const orderSource = (order: Attribution): DispatchSource =>
    appSources.find(app => app.id === order.delivery_app) ??
    (order.delivery_source === paySource.id ? paySource : { id: "business", name: "Заказ бизнеса" });
  const rows: DispatchOrderRow[] = [
    ...scopedPending.map((order): DispatchOrderRow => ({
      key: order.id, code: order.order_code, source: orderSource(order), address: order.delivery_address,
      createdAt: order.created_at, status: order.reassignDeliveryId ? "Ожидает переназначения" : "Ожидает курьера",
      group: "pending", fee: order.delivery_fee, action: order.reassignDeliveryId ? "reassign" : "assign",
    })),
    ...scopedDeliveries.filter(delivery => !scopedPending.some(order => order.reassignDeliveryId === delivery.id))
      .map((delivery): DispatchOrderRow => ({
        key: delivery.id, code: delivery.order?.order_code, source: orderSource(delivery), address: delivery.dropoff_address,
        createdAt: delivery.order?.created_at ?? delivery.created_at,
        status: statusNames[delivery.status] ?? "В работе", courier: delivery.courier_name,
        group: delivery.status === "delivered" ? "delivered" :
          ["failed", "cancelled"].includes(delivery.status) ? "history" : "active",
      })),
  ].sort((a, b) => Date.parse(b.createdAt ?? "") - Date.parse(a.createdAt ?? ""));
  const { mapDeliveries, pickupPoints } = useMemo(() => {
    const waiting = statusFilter === "all" || statusFilter === "pending" ? scopedPending : [];
    const matching = scopedDeliveries.filter(delivery => {
      if (waiting.some(order => order.reassignDeliveryId === delivery.id)) return true;
      return statusFilter === "delivered" ? ["delivered", "failed", "cancelled"].includes(delivery.status) :
        statusFilter !== "pending" && ["queued", "request_sent", "courier_found", "picked_up"].includes(delivery.status);
    });
    return { mapDeliveries: matching, pickupPoints: [
      ...waiting.flatMap(order => order.order_pickup ? [order.order_pickup] : []),
      ...matching.map(delivery => ({ lat: delivery.pickup_lat ?? delivery.order_pickup?.lat ?? null,
        lng: delivery.pickup_lng ?? delivery.order_pickup?.lng ?? null, address: delivery.pickup_address })),
    ] };
  }, [scopedPending, scopedDeliveries, statusFilter]);
  const pickerOrder = pendingOrders.find(order => order.id === pickerOrderId);
  const candidates = ranking?.orderId === pickerOrderId ? ranking?.suggestions.filter(candidate => candidate.canAcceptMore) ?? [] : [];
  const detailRow = rows.find(row => row.key === detailKey);
  const detailPending = pendingOrders.find(order => order.id === detailKey);
  const detailDelivery = deliveries.find(delivery => delivery.id === (detailPending?.reassignDeliveryId ?? detailKey));
  const detailOrder = detailPending ?? detailDelivery?.order;
  const currentTrackPath = detailDelivery
    ? `/track/${encodeURIComponent(detailDelivery.order_id)}?shop=${encodeURIComponent(businessSlug)}` : "";
  const selectScope = (next: string) => {
    if (next === scope) return;
    ++requests.current;
    selectedScope.current = next;
    setScope(next);
    closePicker();
    setDetailKey(undefined);
    if (!preview) {
      setDeliveries([]);
      setPendingOrders([]);
      setRefreshing(true);
    }
    setError("");
  };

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
    <div className="tiyin-business delivery-ui" data-ui-theme="light" onSubmitCapture={preview ? event => {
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
      <header className="ds-header">
        <div className="max-w-xl mx-auto flex items-center justify-between gap-2">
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
              <h1 className="font-semibold text-lg leading-tight truncate">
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
                className="w-8 h-8 rounded-full grid place-items-center text-tiyin-muted"
                aria-label="Установить приложение"
              >
                <Download size={15} />
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                void loadDeliveryHub(accessToken, false);
                setSummaryVersion(version => version + 1);
              }}
              className="w-9 h-9 rounded-full bg-white flex items-center justify-center"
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

      <main className={activeTab === "dispatch" ? "ds-main max-w-xl mx-auto space-y-3" : "tb-content max-w-4xl mx-auto px-4 pt-4 space-y-4"}>
        {preview && <p className="tb-preview-label">Предпросмотр · демонстрационные данные</p>}
        {error && (
          <div className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-2xl px-4 py-3">
            {error}
          </div>
        )}

        {activeTab === "dispatch" && <div className="ds-content">
          <DispatchOverview period={period} changePeriod={next => {
            if (next === period) return;
            setSummary(undefined);
            setSummaryUnavailable(false);
            setPeriod(next);
          }} summary={summary} unavailable={summaryUnavailable || Boolean(preview)} online={onlineCouriers.length} team={couriers.length} />
          <DispatchSources sources={sources} scope={scope} select={selectScope} />
          <DispatchOrders rows={rows} filter={statusFilter} selectFilter={setStatusFilter}
            map={() => setMapOpen(true)} open={setDetailKey} assign={key => void openCourierPicker(key)}
            busy={Boolean(assigningOrderId)} loading={refreshing} />
        </div>}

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
        if (id !== "dispatch") {
          closePicker();
          if (scope) selectScope("");
        }
        setActiveTab(id);
      }}
        className="tb-module-nav ds-nav" variant="floating" items={[
            {
              id: "dispatch" as AppTab,
              label: "Диспетчерская",
              icon: ClipboardList,
            },
            {
              id: "couriers" as AppTab,
              label: "Курьеры",
              icon: Users,
            },
            {
              id: "manage" as AppTab,
              label: "Управление",
              icon: Settings,
            },
          ].map(({icon: Icon, ...item}) => ({ ...item, icon: <Icon size={21} /> }))} />

      {mapOpen && <Sheet title="Карта доставок" close={() => setMapOpen(false)} mode="full">
        <div className="ds-map-heading ds-between">
          <h2>Карта доставок</h2>
          <button type="button" className="ds-pill ds-order-action" onClick={() => setMapOpen(false)}><ArrowLeft size={14} />К списку</button>
        </div>
        <div className="ds-map-dialog">
          <DeliveryMap fullscreen pickupLat={Number(pickupLat) || getCityGeoPreset(selectedCity).lat}
            pickupLng={Number(pickupLng) || getCityGeoPreset(selectedCity).lng}
            cityLabel={scope ? "" : selectedCity} couriers={couriers}
            pickupPoints={pickupPoints} activeDeliveries={mapDeliveries} />
        </div>
      </Sheet>}

      {detailRow && <BottomSheet open title={detailRow.code || "Заказ"} subtitle={detailRow.source.name}
        onClose={() => setDetailKey(undefined)}>
        <div className="space-y-3 text-sm">
          <p><strong>{detailRow.status}</strong></p>
          <p>{detailRow.address || "Адрес не указан"}</p>
          {(detailDelivery?.pickup_address || detailPending?.order_pickup?.address) &&
            <p>Забрать: {detailDelivery?.pickup_address || detailPending?.order_pickup?.address}</p>}
          {detailDelivery?.distance_km ? <p>Расстояние: {detailDelivery.distance_km} км</p> : null}
          {detailOrder?.client_name && <p>{detailOrder.client_name}{detailOrder.client_phone && <> · <a className="ds-blue"
            href={`tel:${detailOrder.client_phone.replace(/[^\d+]/g, "")}`}>{detailOrder.client_phone}</a></>}</p>}
          {detailOrder?.comment && <p>{detailOrder.comment}</p>}
          {Boolean(detailOrder?.items?.length) && <ul className="space-y-1">
            {detailOrder?.items.map((item, index) => <li className="ds-between" key={index}>
              <span>{item.name} × {item.quantity}</span><span>{formatKZT(item.price * item.quantity)}</span>
            </li>)}
          </ul>}
          {typeof detailOrder?.total_price === "number" && <p>Сумма заказа: {formatKZT(detailOrder.total_price)}</p>}
          {typeof detailOrder?.delivery_fee === "number" && <p>Доставка: {formatKZT(detailOrder.delivery_fee)}</p>}
          {detailOrder?.payment_method && <p>Оплата: {detailOrder.payment_method}</p>}
          {detailDelivery?.courier_name && <div className="flex items-center gap-2">
            <span>Курьер: {detailDelivery.courier_name}</span>
            {detailDelivery.courier_phone && <a href={`tel:${detailDelivery.courier_phone.replace(/[^\d+]/g, "")}`} aria-label="Позвонить курьеру" className="ds-blue p-1"><Phone size={16} /></a>}
          </div>}
          {detailPending && <button className="ds-pill ds-order-action" type="button" onClick={() => {
            setDetailKey(undefined);
            void openCourierPicker(detailPending.id);
          }}>{detailPending.reassignDeliveryId ? "Переназначить" : "Назначить курьера"}</button>}
          {detailDelivery && <div className="flex flex-wrap gap-2">
            <button type="button" className="ds-pill ds-order-action" onClick={() => {
              setDetailKey(undefined);
              setActiveTrackCode(detailDelivery.order?.order_code || detailDelivery.order_id);
            }}><Navigation size={14} />Открыть трекинг</button>
            {detailOrder?.client_phone && <a className="ds-pill ds-order-action" target="_blank" rel="noreferrer"
              href={`https://wa.me/${detailOrder.client_phone.replace(/\D/g, "")}?text=${encodeURIComponent(`Следить за доставкой заказа ${detailRow.code ?? ""}: ${originUrl}${currentTrackPath}`)}`}>
              <MessageCircle size={14} />Отправить клиенту</a>}
            <button type="button" className="ds-pill ds-order-action" onClick={async () => {
              try {
                await navigator.clipboard.writeText(originUrl + currentTrackPath);
                showToast("Ссылка скопирована");
              } catch { showToast("Не удалось скопировать ссылку"); }
            }}><Copy size={14} />Ссылка</button>
          </div>}
          {standToken && detailDelivery?.courier_id && ["request_sent", "courier_found", "picked_up"].includes(detailDelivery.status) &&
            <button type="button" className="ds-pill ds-order-action" onClick={() => void advanceTestDelivery(detailDelivery.id,
              detailDelivery.status === "request_sent" ? "accept" : detailDelivery.status === "courier_found" ? "pickup" : "deliver")}>
              {detailDelivery.status === "request_sent" ? "Тест · принять" : detailDelivery.status === "courier_found" ? "Тест · забрать" : "Тест · доставить"}
            </button>}
        </div>
      </BottomSheet>}

      {pickerOrder && <BottomSheet open title={pickerOrder.reassignDeliveryId ? "Переназначить курьера" : "Назначить курьера"}
        subtitle={pickerOrder.order_code} onClose={closePicker} canDismiss={() => !assignmentLock.current}>
        <div className="space-y-2" aria-busy={pickerLoading || Boolean(assigningOrderId)}>
          {pickerError && <p role="alert" className="ds-red text-sm">{pickerError}</p>}
          {pickerLoading ? <p className="ds-muted text-sm">Проверяем занятость…</p> : !ranking && accessToken
            ? <button type="button" className="ds-pill ds-order-action" onClick={() => void openCourierPicker(pickerOrder.id)}>Повторить</button>
            : !candidates.length && <p className="ds-muted text-sm">Сейчас нет свободных курьеров</p>}
          {candidates.map((candidate, index) => {
            const courier = couriers.find(entry => entry.id === candidate.courier.id);
            if (!courier) return null;
            return <button key={courier.id} type="button" disabled={Boolean(assigningOrderId)}
              onClick={() => void handleAssignCourier(pickerOrder.id, courier.id, false, pickerOrder.reassignDeliveryId, pickerOrder.handoffRequired)}
              className="ds-between w-full rounded-xl bg-tiyin-bg p-3 text-left text-sm">
              <span><strong className="block">{courier.name}</strong>
                <span className="ds-muted text-xs">{candidate.activeOrdersCount} / {courier.max_concurrent_orders || 3} заказов</span>
              </span>
              {index === 0 && <span className="ds-blue text-xs">Рекомендуем</span>}
            </button>;
          })}
        </div>
      </BottomSheet>}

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
