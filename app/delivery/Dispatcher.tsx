"use client";
import { DeliveryMap } from "./DeliveryMap";
import { AppManagement } from "@/app/dashboard/AppManagement";
import { Card, MenuRow, PrimaryButton } from "@/components/business-ui";
import { BottomSheet } from "@/components/ui/BottomSheet";
import { Sheet } from "@/components/ui/Sheet";
import { CouriersPanel, type CourierRecord } from "./CouriersPanel";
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
  Copy,
  Download,
  ClipboardList,
  Settings,
  MessageCircle,
  Navigation,
  Package,
  Phone,
  Plus,
  RefreshCw,
  Save,
  Users,
  X,
} from "lucide-react";
import { getSupabaseClient } from "@/lib/supabaseClient";
import { LiveTrackingView } from "@/components/LiveTrackingView";
import "@/components/business-ui/design-tokens.css";
import { formatKZT } from "@/lib/format";
import { getCityGeoPreset } from "@/lib/kzGeo";

interface DeliveryPoint { address: string; lat: number | null; lng: number | null }
interface Attribution { delivery_app?: string | null; delivery_source?: string | null; order_pickup?: DeliveryPoint | null }
interface DeliveryApp { id: string; name: string; connected: boolean }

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
  const [deliveries, setDeliveries] = useState<OwnDeliveryItem[]>(preview?.deliveries ?? []);
  const [pendingOrders, setPendingOrders] = useState<PendingOrderItem[]>(preview?.pendingOrders ?? []);

  const [selectedCity, setSelectedCity] = useState("Алматы");
  const [pickupLat, setPickupLat] = useState("43.238949");
  const [pickupLng, setPickupLng] = useState("76.889709");
  const [dispatchMode, setDispatchMode] = useState<"manual" | "auto">("manual");
  const [defaultPayout, setDefaultPayout] = useState(800);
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
          setDefaultPayout(Number(s.courier_default_payout ?? 800));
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

  const refreshCouriers = (courier?: CourierRecord, archivedId?: string) => {
    if (courier) setCouriers(previous => previous.some(person => person.id === courier.id)
      ? previous.map(person => person.id === courier.id ? courier : person) : [...previous, courier]);
    else if (archivedId) setCouriers(previous => previous.filter(person => person.id !== archivedId));
    void loadDeliveryHub(accessToken, true);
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

      <main className={activeTab !== "manage" ? "ds-main max-w-xl mx-auto space-y-3" : "tb-content max-w-4xl mx-auto px-4 pt-4 space-y-4"}>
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

        {activeTab === "couriers" && <CouriersPanel couriers={couriers} token={accessToken}
          defaultPayout={defaultPayout} refreshVersion={summaryVersion} changed={refreshCouriers}
          links={invitationLinks} setLinks={setInvitationLinks} notify={showToast} />}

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
