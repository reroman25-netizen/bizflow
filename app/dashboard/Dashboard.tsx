"use client";
import { Finance } from "./Finance";
import { confirmed } from "./finance";
import { ProductLibrary } from "./ProductLibrary";
import { PayOverview, type PaymentPanel } from "./PayOverview";
import type { PaymentSettingsPublic } from "@/lib/types";
import { ServiceGrid, Summary } from "@/components/business-ui/Services";
import { CatalogSettings } from "./CatalogSettings";
import { Sheet } from "@/components/ui/Sheet";
import { Loading } from "@/components/ui/Loading";
import { useTelegramBack } from "@/components/ui/interaction";
import { Navigation, useScreenPosition } from "@/components/ui/Navigation";

import ConnectWorkspace from "@/app/design-system/connect-preview/ConnectWorkspace";

import { OrderRecoveryControls } from "@/components/OrderRecoveryControls";
import { useMemo, useState, useEffect, useCallback, useRef } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { QRCodeSVG } from "qrcode.react";
import {
  LayoutGrid, CircleUserRound, WalletCards, Inbox, Home, MessageSquare, PlusCircle,
  ShoppingBag,
  Sparkles,
  Package,
  Settings,
  Building2,
  CreditCard,
  Phone,
  Users,
  QrCode,
  Plus,
  Trash2,
  ExternalLink,
  Copy,
  Check,
  LogOut,
  Mail,
  KeyRound,
  Save,
  PanelLeftOpen,
  PanelLeftClose,
  ChevronRight,
  ChevronLeft,
  ArrowUpRight,
  CheckCircle2,
  X,
  ImagePlus,
  Upload,
  Send,
  FileText,
  Download,
  UserPlus,
  ShieldCheck,
  ChevronDown,
  ChevronUp,
  Palette,
  Truck,
  Link2,
  BarChart3,
  Receipt,
  Archive,
  Bell,
  BellRing,
  Volume2,
  VolumeX,
  Smartphone,
  Gift,
} from "lucide-react";
import { getSupabaseClient } from "@/lib/supabaseClient";
import {
  Business,
  Product,
  ProductItemType,
  Order,
  ClientRecord,
  OrderStatus,
  PaymentStatus,
  StorefrontTemplate,
  TelegramOrderRecipient,
  DeliveryRecord,
} from "@/lib/types";
import { formatKZT, formatDate, slugify } from "@/lib/format";
import { KZ_CITIES } from "@/lib/cities";
import { BUSINESS_CATEGORIES } from "@/lib/categories";
import { uploadBusinessMedia } from "@/lib/uploadMedia";
import {
  getBillingStatus,
  BASE_PLAN_MONTHLY_PRICE,
  BASE_PLAN_TRIAL_MONTHS,
  AI_AUTOPILOT_MONTHLY_PRICE,
} from "@/lib/subscriptionPlans";
import { Card, MenuRow, Metrics } from "@/components/business-ui";
import "@/components/business-ui/design-tokens.css";
import "@/components/business-ui/services.css";
import { BrandLogo } from "@/components/BrandLogo";
import { TiyinLogo } from "@/components/ui/TiyinLogo";
import { TiyinAiCenter } from "@/components/TiyinAiCenter";
import { TelegramMiniAppInit } from "@/components/TelegramMiniAppInit";
import { TelegramAuthButton } from "@/components/TelegramAuthButton";
import { VisualStorefrontEditor } from "@/components/VisualStorefrontEditor";
import { YandexDeliverySettings } from "@/components/YandexDeliverySettings";
import { canActivateFreeProTrial, hasActiveProAccess, getProPlanLabel, SAAS_BASE_MONTHLY_PRICE, SAAS_BASE_TRIAL_MONTHS, SAAS_PRO_MONTHLY_PRICE } from "@/lib/proPlan";
import { OrderDeliveryControl } from "@/components/OrderDeliveryControl";
import { evaluateClientDelivery } from "@/lib/deliveryPricing";
import { CURRENT_OFFER_VERSION } from "@/lib/legalDocs";
import {
  BRAND_COLOR_PRESETS,
  extractDominantColorFromFile,
  extractDominantColorFromUrl,
} from "@/lib/brandColor";

type MainTab = "finance" | "ledger" | "alerts" | "home" | "orders" | "connect" | "ai" | "catalog" | "settings" | "services" | "products" | "analytics";
type SettingsSection = "menu" | "company" | "payments" | "delivery" | "cashback" | "contacts" | "clients" | "share" | "account" | "billing" | "communications" | "ai";

const SOURCE_LABELS: Record<string, { label: string; className: string }> = {
  web: { label: "Витрина", className: "bg-slate-100 text-slate-700" },
  whatsapp: { label: "WhatsApp", className: "bg-emerald-50 text-emerald-700" },
  instagram: { label: "Instagram", className: "bg-pink-50 text-pink-700" },
  telegram: { label: "Telegram", className: "bg-sky-50 text-sky-700" },
  invoice: { label: "Счёт", className: "bg-indigo-50 text-indigo-700" },
};

const ORDER_STATUS_STYLE: Record<OrderStatus, { label: string; className: string }> = {
  new: { label: "Новый", className: "bg-blue-50 text-blue-700" },
  in_progress: { label: "В работе", className: "bg-amber-50 text-amber-700" },
  done: { label: "Выполнен", className: "bg-emerald-50 text-emerald-700" },
  cancelled: { label: "Отменен", className: "bg-slate-100 text-slate-500" },
};

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

function detectDeviceLabel(): string {
  if (typeof navigator === "undefined") return "Устройство";
  const ua = navigator.userAgent || "";
  const isStandalone =
    typeof window !== "undefined" &&
    (window.matchMedia("(display-mode: standalone)").matches ||
      (window.navigator as unknown as { standalone?: boolean }).standalone === true);
  let os = "Браузер";
  if (/iPhone|iPad|iPod/i.test(ua)) os = "iPhone / iPad";
  else if (/Android/i.test(ua)) os = "Android";
  else if (/Windows/i.test(ua)) os = "Windows";
  else if (/Macintosh|Mac OS/i.test(ua)) os = "Mac";
  return isStandalone ? `${os} · Приложение PWA` : `${os} · Веб`;
}

export interface BusinessPreviewData {
  business: Business | null;
  orders: Order[];
  clients: ClientRecord[];
  products: Product[];
  traffic: {
    links: { id: string; label: string; code: string; created_at: string }[];
    totalVisits: number;
    directCount: number;
    qrCount: number;
    customCounts: Record<string, number>;
  };
}

const revenuePeriods = [{ id: "today", label: "День" }, { id: "week", label: "Неделя" }, { id: "month", label: "Месяц" }, { id: "all", label: "Всё" }] as const;
type RevenuePeriod = typeof revenuePeriods[number]["id"];

function periodPicker(current: RevenuePeriod, select: (period: RevenuePeriod) => void) {
  return <div className="ui-segments grid grid-cols-4" role="group" aria-label="Период">
    {revenuePeriods.map(period => <button type="button" key={period.id} aria-pressed={period.id === current}
      onClick={() => select(period.id)}>{period.label}</button>)}
  </div>;
}

function ordersInPeriod(orders: Order[], period: RevenuePeriod) {
  if (period === "all") return orders;
  // Kazakhstan uses UTC+5 year-round. Use calendar days in that time zone.
  const hour = 60 * 60 * 1000;
  const day = 24 * hour;
  const today = Math.floor((Date.now() + 5 * hour) / day) * day - 5 * hour;
  const start = today - day * (period === "week" ? 6 : period === "month" ? 29 : 0);
  return orders.filter(order => {
    const timestamp = Date.parse(order.created_at);
    return timestamp >= start && timestamp < today + day;
  });
}

export default function Dashboard({ preview }: { preview?: BusinessPreviewData }) {
  const router = useRouter();
  const [loading, setLoading] = useState(!preview);
  const [userId, setUserId] = useState<string | null>(null);
  const [accessToken, setAccessToken] = useState<string>("");
  const [linkedTelegramId, setLinkedTelegramId] = useState<string | null>(null);
  const [linkedTelegramUsername, setLinkedTelegramUsername] = useState<string>("");
  const [userEmail, setUserEmail] = useState<string>("");
  const [linkEmailInput, setLinkEmailInput] = useState<string>("");
  const [linkPasswordInput, setLinkPasswordInput] = useState<string>("");
  const [linkingEmail, setLinkingEmail] = useState<boolean>(false);
  const [linkEmailError, setLinkEmailError] = useState<string>("");
  const [tgLinkCode, setTgLinkCode] = useState<string>("");
  const [tgDeepLink, setTgDeepLink] = useState<string>("");
  const [generatingTgCode, setGeneratingTgCode] = useState<boolean>(false);

  const [business, setBusiness] = useState<Business | null>(preview?.business ?? null);
  const [dataErrors, setDataErrors] = useState({products:false, orders:false, clients:false, delivery:false});
  const [products, setProducts] = useState<Product[]>(preview?.products ?? []);
  const [orders, setOrders] = useState<Order[]>(preview?.orders ?? []);
  const [deliveriesByOrder, setDeliveriesByOrder] = useState<Record<string, DeliveryRecord>>({});
  const [clients, setClients] = useState<ClientRecord[]>(preview?.clients ?? []);

  const [activeTab, setActiveTab] = useState<MainTab>("home");
  const [settingsSection, setSettingsSection] = useState<SettingsSection>("menu");
  const [analyticsPeriod, setAnalyticsPeriod] = useState<RevenuePeriod>("all");
  const [revenuePeriod, setRevenuePeriod] = useState<RevenuePeriod>("all");
  const [orderFocus, setOrderFocus] = useState<"new" | "checks" | "paid" | null>(null);
  const [deliveryPanel, setDeliveryPanel] = useState<"menu" | "yandex" | "rates">("menu");
  const [catalogPanel, setCatalogPanel] = useState<"editor" | "links">("editor");
  const [paymentPanel, setPaymentPanel] = useState<PaymentPanel>("menu");
  const [savedPayment, setSavedPayment] = useState<PaymentSettingsPublic | "error" | "loading">(
    preview ? {
      kaspi_pay_link: preview.business?.kaspi_pay_link ?? "", halyk_enabled:false, halyk_api_enabled:false,
      halyk_client_id:"", halyk_terminal_id:"", halyk_has_secret:false, halyk_test_mode:true,
      freedom_api_enabled:false, freedom_merchant_id:"", freedom_has_secret:false, freedom_test_mode:true,
    } : "loading"
  );
  const [payPeriod,setPayPeriod] = useState<RevenuePeriod>("month");
  const entries = useMemo(()=>confirmed(orders,business?.id || ""),[orders,business?.id]);
  const offsets = useRef(new Map<MainTab,number>());
  const scrollTarget = useScreenPosition(activeTab + (activeTab === "settings" ? settingsSection + paymentPanel + deliveryPanel : activeTab === "catalog" ? catalogPanel : ""));
  const [homeServices, setHomeServices] = useState<{ own: boolean; ai: boolean }>({ own: Boolean(preview), ai: false });
  const [sidebarExpanded, setSidebarExpanded] = useState(false);
  const [orderSourceFilter, setOrderSourceFilter] = useState<string>("all");
  const [ordersSubTab, setOrdersSubTab] = useState<"orders" | "clients">("orders");
  const [previewReceiptOrder, setPreviewReceiptOrder] = useState<Order | null>(null);

  const screen = { activeTab, settingsSection, paymentPanel, deliveryPanel, catalogPanel, ordersSubTab, orderFocus, orderSourceFilter };
  // Keep parent screens and offsets only in this mounted workspace.
  const [trail, setTrail] = useState<Array<typeof screen & { offset: number }>>([]);
  const remember = () => {
    const entry = { ...screen, offset: window.scrollY };
    setTrail(previous => [...previous, entry]);
  };
  const goBack = () => {
    const parent = trail.at(-1);
    setUploadError("");
    if (!parent) {
      setActiveTab("services");
      return;
    }
    scrollTarget.current = parent.offset;
    setActiveTab(parent.activeTab);
    setSettingsSection(parent.settingsSection);
    setPaymentPanel(parent.paymentPanel);
    setDeliveryPanel(parent.deliveryPanel);
    setCatalogPanel(parent.catalogPanel);
    setOrdersSubTab(parent.ordersSubTab);
    setOrderFocus(parent.orderFocus);
    setOrderSourceFilter(parent.orderSourceFilter);
    setTrail(trail.slice(0,-1));
  };
  const nested = trail.length > 0 || ["settings","catalog","products","analytics"].includes(activeTab);
  function backAction(){
    if(nested) goBack();
    else handleSelectMainTab(activeTab==="alerts"||activeTab==="connect"?"orders":"home");
  }
  const canBack=nested||activeTab!=="home";
  useTelegramBack(canBack ? backAction : undefined);
  const latestBack=useRef(backAction);
  latestBack.current=backAction;
  useEffect(()=>{
    if(!canBack){
      if(history.state?.tiyinBack) history.back();
      return;
    }
    const arm=()=>history.pushState({tiyinBack:true},"",location.href);
    if(!history.state?.tiyinBack)arm();
    const pop=()=>{
      const dialog=document.querySelector<HTMLDialogElement>("dialog[open]");
      if(dialog)dialog.dispatchEvent(new Event("cancel",{cancelable:true}));
      else latestBack.current();
      arm();
    };
    window.addEventListener("popstate",pop);
    return ()=>window.removeEventListener("popstate",pop);
  },[canBack]);
  const rootTab = trail[0]?.activeTab ?? activeTab;
  const selectedTab = ["orders","connect","alerts"].includes(activeTab)?"orders":["catalog","settings","products","analytics"].includes(rootTab) ? "services" : rootTab;

  // Telegram order recipients (owner / managers without dashboard access)
  const [tgRecipients, setTgRecipients] = useState<TelegramOrderRecipient[]>([]);
  const [tgRecipientsLoading, setTgRecipientsLoading] = useState(false);
  const [tgRecipientsSaving, setTgRecipientsSaving] = useState(false);
  const [newRecName, setNewRecName] = useState("");
  const [newRecChatId, setNewRecChatId] = useState("");
  const [tgRecMessage, setTgRecMessage] = useState("");
  const [tgRecError, setTgRecError] = useState("");
  const [testingChatId, setTestingChatId] = useState<string | null>(null);

  // Bank API Payment Settings (Halyk ePay & Freedom Pay)
  const [halykApiEnabled, setHalykApiEnabled] = useState(false);
  const [halykClientId, setHalykClientId] = useState("");
  const [halykClientSecret, setHalykClientSecret] = useState("");
  const [halykTerminalId, setHalykTerminalId] = useState("");
  const [halykHasSecret, setHalykHasSecret] = useState(false);
  const [halykTestMode, setHalykTestMode] = useState(true);
  const [showHalykGuide, setShowHalykGuide] = useState(false);

  const [freedomApiEnabled, setFreedomApiEnabled] = useState(false);
  const [freedomMerchantId, setFreedomMerchantId] = useState("");
  const [freedomSecretKey, setFreedomSecretKey] = useState("");
  const [freedomHasSecret, setFreedomHasSecret] = useState(false);
  const [freedomTestMode, setFreedomTestMode] = useState(true);
  const [showFreedomGuide, setShowFreedomGuide] = useState(false);

  const [savingPayments, setSavingPayments] = useState(false);

  // Cashback & Loyalty settings
  const [cashbackEnabled, setCashbackEnabled] = useState(false);
  const [cashbackPercent, setCashbackPercent] = useState("5");
  const [cashbackMaxRedeem, setCashbackMaxRedeem] = useState(50);
  const [cashbackWelcomeBonus, setCashbackWelcomeBonus] = useState("0");
  const [cashbackExpireDays, setCashbackExpireDays] = useState<number | null>(null);
  const [savingCashback, setSavingCashback] = useState(false);

  // Client Bonus History & Manual Adjustment Modal
  const [bonusModalClient, setBonusModalClient] = useState<(ClientRecord & { bonus_balance?: number; user_id?: string | null }) | null>(null);
  const [bonusModalMode, setBonusModalMode] = useState<"add" | "deduct">("add");
  const [bonusModalAmount, setBonusModalAmount] = useState("500");
  const [bonusModalNote, setBonusModalNote] = useState("");
  const [bonusModalTransactions, setBonusModalTransactions] = useState<
    { id: string; type: string; amount: number; balance_after: number; order_code: string; note: string; created_at: string }[]
  >([]);
  const [bonusModalLoading, setBonusModalLoading] = useState(false);
  const [bonusModalSaving, setBonusModalSaving] = useState(false);
  const [activatingPro, setActivatingPro] = useState(false);
  const [paymentSaveError, setPaymentSaveError] = useState("");
  const [productQuery,setProductQuery] = useState("");
  const [editProductId,setEditProductId] = useState<string>();
  const [addProductOpen, setAddProductOpen] = useState(false);

  const [origin, setOrigin] = useState("https://tiyin.kz");
  const [copied, setCopied] = useState(false);
  const [copiedLinkCode, setCopiedLinkCode] = useState<string | null>(null);

  // Tracking links & traffic flow analytics
  const [trackingLinks, setTrackingLinks] = useState<
    { id: string; label: string; code: string; created_at: string }[]
  >(preview?.traffic.links ?? []);
  const [visitPeriod, setVisitPeriod] = useState<"today" | "7d" | "30d" | "all">("7d");
  const [visitStats, setVisitStats] = useState<{
    totalVisits: number;
    directCount: number;
    qrCount: number;
    customCounts: Record<string, number>;
  }>(preview?.traffic ?? { totalVisits: 0, directCount: 0, qrCount: 0, customCounts: {} });
  const [trackingFailed,setTrackingFailed] = useState(false);
  const [trackingLoading, setTrackingLoading] = useState(false);
  const [newTrackLabel, setNewTrackLabel] = useState("");
  const [creatingTrackLink, setCreatingTrackLink] = useState(false);
  const [trackLinkError, setTrackLinkError] = useState("");

  // Orders archive toggle (latest 10 shown in main list, older in archive)
  const [showOrdersArchive, setShowOrdersArchive] = useState(false);
  const [copiedInvoiceCode, setCopiedInvoiceCode] = useState<string | null>(null);

  // Invoice slide customization settings (stored on businesses)
  const [invShowLogo, setInvShowLogo] = useState(true);
  const [invShowAddress, setInvShowAddress] = useState(true);
  const [invShowContacts, setInvShowContacts] = useState(true);
  const [invShowClientPhone, setInvShowClientPhone] = useState(true);
  const [invDeliveryEnabled, setInvDeliveryEnabled] = useState(false);
  const [invCashbackEnabled, setInvCashbackEnabled] = useState(true);
  const [invShowKaspi, setInvShowKaspi] = useState(true);
  const [invShowHalyk, setInvShowHalyk] = useState(true);
  const [invShowFreedom, setInvShowFreedom] = useState(true);

  // Create invoice modal
  const [invoiceModalOpen, setInvoiceModalOpen] = useState(false);
  const [newInvoiceTitle, setNewInvoiceTitle] = useState("");
  const [newInvoiceAmount, setNewInvoiceAmount] = useState("");
  const [newInvoiceComment, setNewInvoiceComment] = useState("");
  const [newInvoiceDelivery, setNewInvoiceDelivery] = useState(false);
  const [creatingInvoice, setCreatingInvoice] = useState(false);
  const [invoiceFormError, setInvoiceFormError] = useState("");
  const [createdInvoiceResult, setCreatedInvoiceResult] = useState<{
    code: string;
    title: string;
    amount: number;
  } | null>(null);

  // Live sound & PWA Web Push notifications
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [liveAlertBanner, setLiveAlertBanner] = useState<{
    badge: string;
    title: string;
    subtitle: string;
    itemsPreview?: string;
    orderId?: string;
    createdAtLabel?: string;
  } | null>(null);
  const [pushSupported, setPushSupported] = useState(false);
  const [pushPermission, setPushPermission] = useState<NotificationPermission>("default");
  const [isIosBrowserNotInstalled, setIsIosBrowserNotInstalled] = useState(false);
  const [pushVapidPublicKey, setPushVapidPublicKey] = useState("");
  const [pushSubscriptions, setPushSubscriptions] = useState<
    { id: string; device_label: string; endpoint: string; created_at: string }[]
  >([]);
  const [currentDeviceSubscribed, setCurrentDeviceSubscribed] = useState(false);
  const [pushSubscribing, setPushSubscribing] = useState(false);
  const [pushTesting, setPushTesting] = useState(false);
  const [pushNotice, setPushNotice] = useState("");
  const [pushError, setPushError] = useState("");

  const audioCtxRef = useRef<AudioContext | null>(null);
  const soundEnabledRef = useRef(true);
  const knownOrdersSnapshotRef = useRef<Map<string, { paymentStatus: string; receiptUrl: string }>>(
    new Map()
  );
  const ordersSnapshotReadyRef = useRef(false);

  useEffect(() => {
    soundEnabledRef.current = soundEnabled;
  }, [soundEnabled]);
  const [saveNotice, setSaveNotice] = useState("");
  const [uploadError, setUploadError] = useState("");
  const [uploadingCover, setUploadingCover] = useState(false);
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [uploadingProdImg, setUploadingProdImg] = useState(false);

  // First-time business creation form
  const [createName, setCreateName] = useState("");
  const [createSlug, setCreateSlug] = useState("");
  const [createCity, setCreateCity] = useState("Алматы");
  const [createCategory, setCreateCategory] = useState(BUSINESS_CATEGORIES[0]);
  const [createTagline, setCreateTagline] = useState("");
  const [createLegalName, setCreateLegalName] = useState("");
  const [createBinIin, setCreateBinIin] = useState("");
  const [createOfferAccepted, setCreateOfferAccepted] = useState(false);
  const [createError, setCreateError] = useState("");
  const [creating, setCreating] = useState(false);

  // New product form
  const [newProdName, setNewProdName] = useState("");
  const [newProdPrice, setNewProdPrice] = useState("");
  const [newProdCategory, setNewProdCategory] = useState("Основное");
  const [newProdDesc, setNewProdDesc] = useState("");
  const [newProdType, setNewProdType] = useState<ProductItemType>("product");
  const [newProdDuration, setNewProdDuration] = useState("");
  const [newProdImageUrl, setNewProdImageUrl] = useState("");
  const [newProdGallery, setNewProdGallery] = useState<string[]>([]);

  const loadBusinessData = useCallback(async (uid: string) => {
    const supabase = getSupabaseClient();
    const { data: biz, error: lookupError } = await supabase
      .from("businesses")
      .select("*")
      .eq("owner_id", uid)
      .maybeSingle();

    if (lookupError) {
      setLoading(false);
      setUserId(null);
      setCreateError("Не удалось проверить доступ к кабинету. Обновите страницу.");
      return;
    }
    if (!biz) {
      setBusiness(null);
      setLoading(false);
      return;
    }

    const typedBiz: Business = {
      ...(biz as Business),
      city: (biz as Business).city || "Алматы",
      category: (biz as Business).category || BUSINESS_CATEGORIES[0],
      instagram: (biz as Business).instagram || "",
      cover_url: (biz as Business).cover_url || "",
      logo_url: (biz as Business).logo_url || "",
      pwa_short_name: (biz as Business).pwa_short_name || "",
      pwa_enabled: (biz as Business).pwa_enabled ?? true,
      storefront_template:
        (biz as Business).storefront_template === "services" ? "services" : "shop",
      brand_color: (biz as Business).brand_color || "#111827",
      plan_tier: (biz as Business).plan_tier || "base",
      pro_trial_used: Boolean((biz as Business).pro_trial_used),
      pro_trial_ends_at: (biz as Business).pro_trial_ends_at || null,
      trial_ends_at: (biz as Business).trial_ends_at || null,
      paid_until: (biz as Business).paid_until || null,
      billing_note: (biz as Business).billing_note || "",
      kaspi_pay_link: (biz as Business).kaspi_pay_link || "",
      halyk_enabled: Boolean((biz as Business).halyk_enabled),
      halyk_api_enabled: Boolean((biz as Business).halyk_api_enabled),
      freedom_api_enabled: Boolean((biz as Business).freedom_api_enabled),
      delivery_enabled: Boolean((biz as Business).delivery_enabled),
      delivery_api_enabled: Boolean((biz as Business).delivery_api_enabled),
      delivery_pricing_mode:
        (biz as Business).delivery_pricing_mode === "included" ? "included" : "fixed",
      delivery_fixed_price: Number((biz as Business).delivery_fixed_price || 0),
      delivery_free_from: (biz as Business).delivery_free_from ?? null,
      delivery_min_order: (biz as Business).delivery_min_order ?? null,
      delivery_show_included_badge: (biz as Business).delivery_show_included_badge !== false,
      delivery_pickup_address: (biz as Business).delivery_pickup_address || "",
      delivery_pickup_lat: (biz as Business).delivery_pickup_lat ?? null,
      delivery_pickup_lng: (biz as Business).delivery_pickup_lng ?? null,
      delivery_pickup_entrance: (biz as Business).delivery_pickup_entrance || "",
      delivery_pickup_phone: (biz as Business).delivery_pickup_phone || "",
      delivery_pickup_comment: (biz as Business).delivery_pickup_comment || "",
      legal_name: (biz as Business).legal_name || "",
      bin_iin: (biz as Business).bin_iin || "",
      offer_accepted_at: (biz as Business).offer_accepted_at || null,
      offer_version: (biz as Business).offer_version || "",
    };
    setBusiness(typedBiz);
    const rawBiz = biz as Record<string, unknown>;
    setInvShowLogo(rawBiz.invoice_show_logo !== false);
    setInvShowAddress(rawBiz.invoice_show_address !== false);
    setInvShowContacts(rawBiz.invoice_show_contacts !== false);
    setInvShowClientPhone(rawBiz.invoice_show_client_phone !== false);
    setInvDeliveryEnabled(Boolean(rawBiz.invoice_delivery_enabled));
    setInvCashbackEnabled(rawBiz.invoice_cashback_enabled !== false);
    setInvShowKaspi(rawBiz.invoice_show_kaspi !== false);
    setInvShowHalyk(rawBiz.invoice_show_halyk !== false);
    setInvShowFreedom(rawBiz.invoice_show_freedom !== false);
    setCashbackEnabled(Boolean(rawBiz.cashback_enabled));
    setCashbackPercent(String(rawBiz.cashback_percent ?? 5));
    setCashbackMaxRedeem(Number(rawBiz.cashback_max_redeem_percent ?? 50));
    setCashbackWelcomeBonus(String(rawBiz.cashback_welcome_bonus ?? 0));
    setCashbackExpireDays(
      rawBiz.cashback_expire_days && Number(rawBiz.cashback_expire_days) > 0
        ? Number(rawBiz.cashback_expire_days)
        : null
    );

    const [prodRes, ordRes, cliRes, delivRes] = await Promise.all([
      supabase
        .from("products")
        .select("*")
        .eq("business_id", typedBiz.id)
        .order("created_at", { ascending: false }),
      supabase
        .from("orders")
        .select("*")
        .eq("business_id", typedBiz.id)
        .order("created_at", { ascending: false }),
      supabase
        .from("clients")
        .select("*")
        .eq("business_id", typedBiz.id)
        .order("last_order_at", { ascending: false }),
      supabase
        .from("deliveries")
        .select("*")
        .eq("business_id", typedBiz.id)
        .order("created_at", { ascending: false }),
    ]);

    setDataErrors({products:!!prodRes.error, orders:!!ordRes.error, clients:!!cliRes.error, delivery:!!delivRes.error});
    setProducts((prodRes.data as Product[]) || []);
    const loadedOrders = (ordRes.data as Order[]) || [];
    setOrders(loadedOrders);
    const snap = new Map<string, { paymentStatus: string; receiptUrl: string }>();
    for (const o of loadedOrders) {
      snap.set(o.id, {
        paymentStatus: o.payment_status || "unpaid",
        receiptUrl: o.receipt_url || "",
      });
    }
    knownOrdersSnapshotRef.current = snap;
    ordersSnapshotReadyRef.current = true;
    setClients((cliRes.data as ClientRecord[]) || []);

    const dMap: Record<string, DeliveryRecord> = {};
    for (const d of ((delivRes.data as DeliveryRecord[]) || [])) {
      const existing = dMap[d.order_id];
      const isNewActive = !["cancelled", "failed"].includes(d.status);
      const isExistingActive = existing && !["cancelled", "failed"].includes(existing.status);
      if (!existing || (isNewActive && !isExistingActive)) {
        dMap[d.order_id] = d;
      }
    }
    setDeliveriesByOrder(dMap);
    setLoading(false);
  }, []);

  useEffect(() => {
    if (typeof window !== "undefined") {
      setOrigin(preview ? "https://example.com" : window.location.origin);
      const urlTab = new URLSearchParams(window.location.search).get("tab");
      const allowedTabs: MainTab[] = ["home", "finance", "alerts", "orders", "connect", "ai", "catalog", "settings", "services", "products"];
      if (urlTab && allowedTabs.includes(urlTab as MainTab)) {
        if (urlTab === "ai") {
          setActiveTab("settings");
          setSettingsSection("ai");
        } else setActiveTab(urlTab as MainTab);
      }
    }

    if (preview) return;

    const init = async () => {
      const supabase = getSupabaseClient();
      const { data } = await supabase.auth.getSession();
      const session = data.session;

      if (!session?.user) {
        router.replace("/auth?mode=business&tab=login");
        return;
      }

      // Проверяем, что сессия реально живая на сервере (иначе авто-сброс)
      const { data: verifiedUserData, error: verifiedUserErr } =
        await supabase.auth.getUser();

      if (verifiedUserErr || !verifiedUserData.user || verifiedUserData.user.is_anonymous || verifiedUserData.user.id !== session.user.id) {
        await supabase.auth.signOut();
        router.replace("/auth?mode=business&tab=login");
        return;
      }

      const user = verifiedUserData.user;

      const { data: prof } = await supabase
        .from("profiles")
        .select("telegram_id, telegram_username")
        .eq("id", user.id)
        .maybeSingle();

      if (prof?.telegram_id) {
        setLinkedTelegramId(String(prof.telegram_id));
        setLinkedTelegramUsername(String(prof.telegram_username || ""));
      }

      setUserId(user.id);
      setAccessToken(session.access_token);
      setUserEmail(user.email || "");
      await loadBusinessData(user.id);

      setTgRecipientsLoading(true);
      try {
        const recRes = await fetch("/api/dashboard/order-recipients", {
          headers: { Authorization: `Bearer ${session.access_token}` },
        });
        if (recRes.ok) {
          const recJson = await recRes.json();
          if (Array.isArray(recJson.recipients)) {
            setTgRecipients(recJson.recipients);
          }
        }
      } catch {
        // ignore
      } finally {
        setTgRecipientsLoading(false);
      }

      try {
        const payRes = await fetch("/api/dashboard/payment-settings", {
          headers: { Authorization: `Bearer ${session.access_token}` },
        });
        if (payRes.ok) {
          const payJson = await payRes.json();
          const s = payJson.settings;
          setSavedPayment(s || "error");
          if (s) {
            setHalykApiEnabled(Boolean(s.halyk_api_enabled));
            setHalykClientId(s.halyk_client_id || "");
            setHalykTerminalId(s.halyk_terminal_id || "");
            setHalykHasSecret(Boolean(s.halyk_has_secret));
            setHalykTestMode(s.halyk_test_mode ?? true);
            setFreedomApiEnabled(Boolean(s.freedom_api_enabled));
            setFreedomMerchantId(s.freedom_merchant_id || "");
            setFreedomHasSecret(Boolean(s.freedom_has_secret));
            setFreedomTestMode(s.freedom_test_mode ?? true);
          }
        } else setSavedPayment("error");
      } catch {
        setSavedPayment("error");
      }
    };

    init();
  }, [router, loadBusinessData, preview]);

  const playOrderChime = useCallback((force = false) => {
    if (!force && !soundEnabledRef.current) return;
    if (typeof window === "undefined") return;
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext;
      if (!AudioCtx) return;
      if (!audioCtxRef.current) {
        audioCtxRef.current = new AudioCtx();
      }
      const ctx = audioCtxRef.current;
      if (ctx.state === "suspended") {
        ctx.resume().catch(() => {});
      }
      const now = ctx.currentTime;
      const notes = [1046.5, 1318.51]; // C6 -> E6 clean Apple-style two-tone chime
      notes.forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = "sine";
        osc.frequency.setValueAtTime(freq, now + idx * 0.14);
        gain.gain.setValueAtTime(0.0001, now + idx * 0.14);
        gain.gain.exponentialRampToValueAtTime(0.22, now + idx * 0.14 + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.14 + 0.42);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now + idx * 0.14);
        osc.stop(now + idx * 0.14 + 0.45);
      });
    } catch {
      // ignore audio errors
    }
  }, []);

  // Unlock AudioContext on first tap/click + restore saved sound setting
  useEffect(() => {
    if (typeof window === "undefined") return;
    const savedSound = window.localStorage.getItem("tiyin_order_sound");
    if (savedSound === "off") {
      setSoundEnabled(false);
    }

    const unlockAudio = () => {
      try {
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext })
            .webkitAudioContext;
        if (!AudioCtx) return;
        if (!audioCtxRef.current) {
          audioCtxRef.current = new AudioCtx();
        }
        if (audioCtxRef.current.state === "suspended") {
          audioCtxRef.current.resume().catch(() => {});
        }
      } catch {
        // ignore
      }
    };

    window.addEventListener("pointerdown", unlockAudio, { passive: true });
    window.addEventListener("keydown", unlockAudio, { passive: true });
    return () => {
      window.removeEventListener("pointerdown", unlockAudio);
      window.removeEventListener("keydown", unlockAudio);
    };
  }, []);

  // Initialize PWA Service Worker & Web Push subscription state
  const loadPushSettings = useCallback(async (tokenStr: string) => {
    if (!tokenStr || typeof window === "undefined") return;
    try {
      const res = await fetch("/api/dashboard/push", {
        headers: { Authorization: `Bearer ${tokenStr}` },
      });
      if (!res.ok) return;
      const json = await res.json();
      if (json.publicKey) {
        setPushVapidPublicKey(String(json.publicKey));
      }
      const subsList = Array.isArray(json.subscriptions) ? json.subscriptions : [];
      setPushSubscriptions(subsList);

      if ("serviceWorker" in navigator) {
        const reg = await navigator.serviceWorker.getRegistration("/");
        const currentSub = await reg?.pushManager?.getSubscription();
        if (currentSub?.endpoint) {
          setCurrentDeviceSubscribed(
            subsList.some((s: { endpoint: string }) => s.endpoint === currentSub.endpoint)
          );
        } else {
          setCurrentDeviceSubscribed(false);
        }
      }
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    if (preview || typeof window === "undefined") return;
    const ua = navigator.userAgent || "";
    const isIos = /iPhone|iPad|iPod/i.test(ua);
    const isStandalone =
      window.matchMedia("(display-mode: standalone)").matches ||
      (window.navigator as unknown as { standalone?: boolean }).standalone === true;

    if (isIos && !isStandalone) {
      setIsIosBrowserNotInstalled(true);
    }

    const supported =
      "serviceWorker" in navigator &&
      "PushManager" in window &&
      "Notification" in window;
    setPushSupported(supported);

    if ("Notification" in window) {
      setPushPermission(Notification.permission);
    }

    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch(() => {});
      const onSwMessage = (event: MessageEvent) => {
        if (event.data?.type === "TIYIN_PUSH_RECEIVED") {
          const p = event.data?.payload || {};
          setLiveAlertBanner({
            badge: "TIYIN OS",
            title: String(p.title || "Новое уведомление в кабинете"),
            subtitle: String(p.body || "Откройте раздел «Заказы» для просмотра"),
            createdAtLabel: "сейчас",
          });
          playOrderChime();
          if (userId) {
            loadBusinessData(userId);
          }
        }
      };
      navigator.serviceWorker.addEventListener("message", onSwMessage);
      return () => {
        navigator.serviceWorker.removeEventListener("message", onSwMessage);
      };
    }
  }, [playOrderChime, userId, loadBusinessData, preview]);

  // Auto-hide floating top notification banner after 12 seconds
  useEffect(() => {
    if (!liveAlertBanner) return;
    const t = window.setTimeout(() => {
      setLiveAlertBanner(null);
    }, 12000);
    return () => window.clearTimeout(t);
  }, [liveAlertBanner]);

  const fireSystemBannerNotification = useCallback(
    async (title: string, body: string, tag: string) => {
      if (typeof window === "undefined" || !("Notification" in window)) return;
      if (Notification.permission !== "granted") return;
      try {
        if ("serviceWorker" in navigator) {
          const reg = await navigator.serviceWorker.getRegistration("/");
          if (reg && "showNotification" in reg) {
            await reg.showNotification(title, {
              body,
              icon: "/tiyin-mark-light.png",
              badge: "/tiyin-mark-light.png",
              tag,
              data: { url: "/dashboard?tab=orders" },
            });
            return;
          }
        }
        new Notification(title, {
          body,
          icon: "/tiyin-mark-light.png",
          tag,
        });
      } catch {
        // ignore system notification errors
      }
    },
    []
  );

  useEffect(() => {
    if (accessToken && business?.id) {
      loadPushSettings(accessToken);
    }
  }, [accessToken, business?.id, loadPushSettings]);

  // Live Orders & Payments sync (Supabase Realtime + 15s background check + sound chime + banner)
  useEffect(() => {
    if (preview || !business?.id) return;
    const supabase = getSupabaseClient();

    const processIncomingOrders = (latestList: Order[]) => {
      if (!ordersSnapshotReadyRef.current) return;
      const snap = knownOrdersSnapshotRef.current;
      let alertToShow: {
        badge: string;
        title: string;
        subtitle: string;
        itemsPreview?: string;
        orderId?: string;
        createdAtLabel?: string;
        tag: string;
      } | null = null;

      for (const ord of latestList) {
        const prev = snap.get(ord.id);
        const curPay = ord.payment_status || "unpaid";
        const curReceipt = ord.receipt_url || "";
        const itemsText = Array.isArray(ord.items)
          ? ord.items.map((i) => `${i.name} ×${i.quantity}`).join(", ")
          : "";

        if (!prev) {
          snap.set(ord.id, { paymentStatus: curPay, receiptUrl: curReceipt });
          const isInvoice = ord.source === "invoice";
          alertToShow = {
            badge: isInvoice ? "Счёт по ссылке" : "Новый заказ",
            title: `${ord.order_code} · ${formatKZT(ord.total_price)}`,
            subtitle: `${ord.client_name} • ${ord.client_phone}`,
            itemsPreview: itemsText,
            orderId: ord.id,
            createdAtLabel: "сейчас",
            tag: `live-order-${ord.id}`,
          };
        } else {
          const becamePaid = prev.paymentStatus !== "paid" && curPay === "paid";
          const gotReceipt = !prev.receiptUrl && Boolean(curReceipt);
          if (becamePaid || gotReceipt) {
            alertToShow = {
              badge: becamePaid ? "Оплата подтверждена" : "Чек Kaspi Pay",
              title: `${ord.order_code} · ${formatKZT(ord.total_price)}`,
              subtitle: `${ord.client_name} • ${ord.client_phone}`,
              itemsPreview: itemsText,
              orderId: ord.id,
              createdAtLabel: "сейчас",
              tag: `live-pay-${ord.id}-${curPay}-${Boolean(curReceipt)}`,
            };
          }
          snap.set(ord.id, { paymentStatus: curPay, receiptUrl: curReceipt });
        }
      }

      if (alertToShow) {
        setOrders(latestList);
        setLiveAlertBanner({
          badge: alertToShow.badge,
          title: alertToShow.title,
          subtitle: alertToShow.subtitle,
          itemsPreview: alertToShow.itemsPreview,
          orderId: alertToShow.orderId,
          createdAtLabel: alertToShow.createdAtLabel,
        });
        playOrderChime();
        fireSystemBannerNotification(
          `${alertToShow.badge}: ${alertToShow.title}`,
          alertToShow.itemsPreview
            ? `${alertToShow.subtitle} — ${alertToShow.itemsPreview}`
            : alertToShow.subtitle,
          alertToShow.tag
        );
      }
    };

    const intervalId = window.setInterval(async () => {
      if (document.visibilityState !== "visible") return;
      const { data } = await supabase
        .from("orders")
        .select("*")
        .eq("business_id", business.id)
        .order("created_at", { ascending: false });
      if (Array.isArray(data)) {
        setDataErrors(prev => prev.orders ? {...prev, orders:false} : prev);
        processIncomingOrders(data as Order[]);
      }
    }, 15000);

    return () => {
      window.clearInterval(intervalId);
    };
  }, [business?.id, playOrderChime, fireSystemBannerNotification]);

  const loadTrackingLinks = useCallback(
    async (tokenStr: string, periodVal: "today" | "7d" | "30d" | "all") => {
      if (!tokenStr) return;
      setTrackingLoading(true);
      try {
        const res = await fetch(
          `/api/dashboard/tracking-links?period=${periodVal}`,
          {
            headers: { Authorization: `Bearer ${tokenStr}` },
          }
        );
        if (res.ok) {
          const json = await res.json();
          if (Array.isArray(json.links)) {
            setTrackingLinks(json.links);
          }
          setTrackingFailed(!json.stats);
          if (json.stats) {
            setVisitStats({
              totalVisits: Number(json.stats.totalVisits || 0),
              directCount: Number(json.stats.directCount || 0),
              qrCount: Number(json.stats.qrCount || 0),
              customCounts: json.stats.customCounts || {},
            });
          }
        } else setTrackingFailed(true);
      } catch {
        setTrackingFailed(true);
      } finally {
        setTrackingLoading(false);
      }
    },
    []
  );

  useEffect(() => {
    if (accessToken && (activeTab === "home" || (activeTab === "catalog" && catalogPanel === "links"))) {
      loadTrackingLinks(accessToken, visitPeriod);
    }
  }, [activeTab, catalogPanel, accessToken, visitPeriod, loadTrackingLinks]);

  useEffect(() => {
    if (!accessToken || activeTab !== "home") return;
    const controller = new AbortController();
    const options = { headers: { Authorization: `Bearer ${accessToken}` }, signal: controller.signal, cache: "no-store" as const };
    void Promise.allSettled([
      fetch("/api/dashboard/couriers", options).then(async response => response.ok && (await response.json()).couriers?.some((courier: { is_active?: boolean }) => courier.is_active) === true),
      fetch("/api/dashboard/ai-center", options).then(async response => response.ok && Boolean((await response.json()).aiConfig?.ai_enabled)),
    ]).then(([own, ai]) => {
      if (!controller.signal.aborted) setHomeServices({ own: own.status === "fulfilled" && own.value, ai: ai.status === "fulfilled" && ai.value });
    });
    return () => controller.abort();
  }, [accessToken, activeTab]);

  const openSettings = (sec: SettingsSection) => {
    remember();
    if (sec === "share") {
      setActiveTab("catalog");
      setCatalogPanel("links");
      return;
    }
    if (sec === "delivery") setDeliveryPanel("menu");
    if (sec === "payments") setPaymentPanel("menu");
    setActiveTab("settings");
    setSettingsSection(sec);
    setUploadError("");
  };

  const showNotice = (msg: string) => {
    setSaveNotice(msg);
    setTimeout(() => setSaveNotice(""), 3000);
  };

  const handleActivateProTrial = async () => {
    if (!accessToken || !business) return;
    setActivatingPro(true);
    setUploadError("");
    try {
      const res = await fetch("/api/dashboard/subscription/activate-pro-trial", {
        method: "POST",
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      const json = await res.json();
      if (!res.ok) {
        setUploadError(json.error || "Не удалось активировать пробный период PRO.");
        return;
      }
      setBusiness((prev) =>
        prev
          ? {
              ...prev,
              plan_tier: "pro",
              pro_trial_used: true,
              pro_trial_ends_at: json.pro_trial_ends_at,
              trial_ends_at: json.trial_ends_at,
            }
          : prev
      );
      showNotice("Тариф «Бизнес PRO» активирован бесплатно на 30 дней! API банков и Яндекс Доставка открыты.");
    } catch {
      setUploadError("Ошибка сети при активации Бизнес PRO.");
    } finally {
      setActivatingPro(false);
    }
  };

  const handleCreateBusiness = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!userId) return;
    setCreateError("");
    setCreating(true);

    const finalSlug = slugify(createSlug || createName);
    const reserved = ["admin", "dashboard", "auth", "api"];
    if (!finalSlug || finalSlug.length < 2 || reserved.includes(finalSlug)) {
      setCreateError("Укажите другое название или короткую ссылку на латинице.");
      setCreating(false);
      return;
    }

    if (!createOfferAccepted) {
      setCreateError("Подтвердите согласие с Договором оферты и Политикой конфиденциальности.");
      setCreating(false);
      return;
    }

    const supabase = getSupabaseClient();
    const { error } = await supabase.from("businesses").insert({
      owner_id: userId,
      name: createName.trim(),
      slug: finalSlug,
      city: createCity,
      category: createCategory,
      tagline: createTagline.trim(),
      legal_name: createLegalName.trim(),
      bin_iin: createBinIin.replace(/\D/g, "").slice(0, 12),
      offer_accepted_at: new Date().toISOString(),
      offer_version: CURRENT_OFFER_VERSION,
    });

    if (error) {
      if (error.code === "23505") {
        setCreateError("Такая короткая ссылка уже занята. Придумайте другую.");
      } else {
        setCreateError(error.message);
      }
      setCreating(false);
      return;
    }

    if (linkedTelegramId && accessToken) {
      await fetch("/api/dashboard/ai-center", {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({
          ownerTelegramChatId: linkedTelegramId,
        }),
      }).catch(() => {});
    }

    await loadBusinessData(userId);
    setCreating(false);
  };

  const handleSaveBusiness = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!business) return;
    const supabase = getSupabaseClient();
    const { error } = await supabase
      .from("businesses")
      .update({
        name: business.name,
        city: business.city,
        category: business.category || BUSINESS_CATEGORIES[0],
        tagline: business.tagline,
        services_description: business.services_description,
        address: business.address,
        working_hours: business.working_hours,
        phone: business.phone,
        whatsapp: business.whatsapp,
        telegram: business.telegram,
        instagram: (business.instagram || "").trim(),
        cover_url: (business.cover_url || "").trim(),
        logo_url: (business.logo_url || "").trim(),
        pwa_short_name: (business.pwa_short_name || "").trim().slice(0, 12),
        storefront_template: business.storefront_template || "shop",
        brand_color: (business.brand_color || "#111827").trim(),
        kaspi_pay_link: (business.kaspi_pay_link || "").trim(),
        halyk_enabled: Boolean(business.halyk_enabled),
        legal_name: (business.legal_name || "").trim(),
        bin_iin: (business.bin_iin || "").replace(/\D/g, "").slice(0, 12),
      })
      .eq("id", business.id);

    if (!error) {
      showNotice("Изменения сохранены и уже видны на витрине.");
    }
  };

  const handleSavePaymentSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!business || !accessToken) return;
    setSavingPayments(true);
    setPaymentSaveError("");
    try {
      const res = await fetch("/api/dashboard/payment-settings", {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({
          kaspi_pay_link: (business.kaspi_pay_link || "").trim(),
          halyk_enabled: Boolean(business.halyk_enabled),
          halyk_api_enabled: halykApiEnabled,
          halyk_client_id: halykClientId.trim(),
          halyk_client_secret: halykClientSecret.trim(),
          halyk_terminal_id: halykTerminalId.trim(),
          halyk_test_mode: halykTestMode,
          freedom_api_enabled: freedomApiEnabled,
          freedom_merchant_id: freedomMerchantId.trim(),
          freedom_secret_key: freedomSecretKey.trim(),
          freedom_test_mode: freedomTestMode,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setPaymentSaveError(json.error || "Не удалось сохранить настройки оплаты.");
        return;
      }
      const supabase = getSupabaseClient();
      await supabase
        .from("businesses")
        .update({
          invoice_show_logo: invShowLogo,
          invoice_show_address: invShowAddress,
          invoice_show_contacts: invShowContacts,
          invoice_show_client_phone: invShowClientPhone,
          invoice_delivery_enabled: invDeliveryEnabled,
          invoice_cashback_enabled: invCashbackEnabled,
          invoice_show_kaspi: invShowKaspi,
          invoice_show_halyk: invShowHalyk,
          invoice_show_freedom: invShowFreedom,
        })
        .eq("id", business.id);

      const s = json.settings;
      if (s) {
        setSavedPayment(s);
        setBusiness({
          ...business,
          kaspi_pay_link: s.kaspi_pay_link,
          halyk_enabled: s.halyk_enabled,
          halyk_api_enabled: s.halyk_api_enabled,
          freedom_api_enabled: s.freedom_api_enabled,
        });
        setHalykHasSecret(Boolean(s.halyk_has_secret));
        setFreedomHasSecret(Boolean(s.freedom_has_secret));
        setHalykClientSecret("");
        setFreedomSecretKey("");
      }
      showNotice("Настройки оплаты сохранены и уже активны на витрине!");
    } catch {
      setPaymentSaveError("Ошибка соединения с сервером.");
    } finally {
      setSavingPayments(false);
    }
  };

  const handleUploadCover = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (preview) { showNotice("Действие доступно в рабочем кабинете"); return; }
    const file = e.target.files?.[0];
    if (!file || !business) return;
    setUploadError("");
    setUploadingCover(true);
    const res = await uploadBusinessMedia({
      businessId: business.id,
      folder: "covers",
      file,
    });
    setUploadingCover(false);
    e.target.value = "";

    if (res.error || !res.url) {
      setUploadError(res.error || "Ошибка загрузки обложки.");
      return;
    }

    const updated = { ...business, cover_url: res.url };
    setBusiness(updated);
    const supabase = getSupabaseClient();
    await supabase
      .from("businesses")
      .update({ cover_url: res.url })
      .eq("id", business.id);
    showNotice("Обложка витрины обновлена!");
  };

  const handleRemoveCover = async () => {
    if (preview) { showNotice("Действие доступно в рабочем кабинете"); return; }
    if (!business) return;
    setBusiness({ ...business, cover_url: "" });
    const supabase = getSupabaseClient();
    await supabase.from("businesses").update({ cover_url: "" }).eq("id", business.id);
    showNotice("Установлена стандартная обложка TIYIN.");
  };

  const handleUploadLogo = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (preview) { showNotice("Действие доступно в рабочем кабинете"); return; }
    const file = e.target.files?.[0];
    if (!file || !business) return;
    setUploadError("");
    setUploadingLogo(true);

    const input = e.currentTarget;
    try {
      const [res, autoColor] = await Promise.all([
        uploadBusinessMedia({ businessId: business.id, folder: "logos", file }),
        extractDominantColorFromFile(file).catch(() => null),
      ]);
      if (res.error || !res.url) {
        setUploadError(res.error || "Ошибка загрузки логотипа.");
        return;
      }

      const nextColor = autoColor || business.brand_color || "#111827";
      const supabase = getSupabaseClient();
      const { data, error } = await supabase
        .from("businesses")
        .update({ logo_url: res.url, brand_color: nextColor })
        .eq("id", business.id)
        .select("id")
        .maybeSingle();
      if (error || !data) {
        setUploadError("Файл загружен, но сохранить логотип в настройках бизнеса не удалось.");
        return;
      }

      setBusiness({ ...business, logo_url: res.url, brand_color: nextColor });
      showNotice(
        autoColor
          ? "Логотип обновлён и цвет бренда подобран автоматически!"
          : "Логотип приложения обновлён!"
      );
    } catch {
      setUploadError("Не удалось обновить логотип приложения. Попробуйте ещё раз.");
    } finally {
      setUploadingLogo(false);
      input.value = "";
    }
  };

  const handleSaveBrandColor = async (hexColor: string) => {
    if (preview) { showNotice("Действие доступно в рабочем кабинете"); return; }
    if (!business) return;
    const cleanHex = hexColor.trim() || "#111827";
    setBusiness({ ...business, brand_color: cleanHex });
    const supabase = getSupabaseClient();
    const { error } = await supabase
      .from("businesses")
      .update({ brand_color: cleanHex })
      .eq("id", business.id);
    if (!error) {
      showNotice("Цвет бренда обновлён на витрине!");
    }
  };

  const handleAutoPickBrandColor = async () => {
    if (preview) { showNotice("Действие доступно в рабочем кабинете"); return; }
    if (!business?.logo_url) return;
    const detected = await extractDominantColorFromUrl(business.logo_url);
    if (!detected) {
      setUploadError(
        "Не удалось автоматически считать цвет с этого логотипа — выберите цвет вручную ниже."
      );
      return;
    }
    await handleSaveBrandColor(detected);
  };

  const handleRemoveLogo = async () => {
    if (preview) { showNotice("Действие доступно в рабочем кабинете"); return; }
    if (!business) return;
    setBusiness({ ...business, logo_url: "" });
    const supabase = getSupabaseClient();
    await supabase.from("businesses").update({ logo_url: "" }).eq("id", business.id);
    showNotice("Логотип удален (будет использоваться иконка с инициалами бизнеса).");
  };

  const handleSavePwaShortName = async () => {
    if (preview) { showNotice("Действие доступно в рабочем кабинете"); return; }
    if (!business) return;
    const cleanShort = (business.pwa_short_name || "").trim().slice(0, 12);
    setBusiness({ ...business, pwa_short_name: cleanShort });
    const supabase = getSupabaseClient();
    const { error } = await supabase
      .from("businesses")
      .update({ pwa_short_name: cleanShort })
      .eq("id", business.id);
    if (!error) {
      showNotice("Короткое имя приложения сохранено!");
    }
  };

  const handleSelectStorefrontTemplate = async (tpl: StorefrontTemplate) => {
    if (preview) { showNotice("Действие доступно в рабочем кабинете"); return; }
    if (!business) return;
    setBusiness({ ...business, storefront_template: tpl });
    if (tpl === "services") {
      setNewProdType("service");
    } else {
      setNewProdType("product");
    }
    const supabase = getSupabaseClient();
    const { error } = await supabase
      .from("businesses")
      .update({ storefront_template: tpl })
      .eq("id", business.id);
    if (!error) {
      showNotice(
        tpl === "services"
          ? "Включён шаблон «Услуги и запись»!"
          : "Включён шаблон «Магазин / Еда»!"
      );
    }
  };

  const handleUploadProductPhoto = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (preview) { showNotice("Действие доступно в рабочем кабинете"); return; }
    const file = e.target.files?.[0];
    if (!file || !business) return;
    setUploadError("");
    setUploadingProdImg(true);
    const res = await uploadBusinessMedia({
      businessId: business.id,
      folder: "products",
      file,
    });
    setUploadingProdImg(false);
    e.target.value = "";

    if (res.error || !res.url) {
      setUploadError(res.error || "Ошибка загрузки фото товара.");
      return;
    }
    setNewProdImageUrl(res.url);
  };

  const handleUploadGalleryPhoto = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (preview) { showNotice("Действие доступно в рабочем кабинете"); return; }
    const file = e.target.files?.[0];
    if (!file || !business) return;
    if (newProdGallery.length >= 4) {
      setUploadError("Можно добавить до 4 дополнительных фото.");
      return;
    }
    setUploadError("");
    setUploadingProdImg(true);
    const res = await uploadBusinessMedia({
      businessId: business.id,
      folder: "products",
      file,
    });
    setUploadingProdImg(false);
    e.target.value = "";

    if (res.error || !res.url) {
      setUploadError(res.error || "Ошибка загрузки дополнительного фото.");
      return;
    }
    setNewProdGallery((prev) => [...prev, res.url!]);
  };

  const handleAddProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!business) return;
    const priceNum = parseInt(newProdPrice, 10);
    if (!newProdName.trim() || isNaN(priceNum) || priceNum < 0) return;

    const supabase = getSupabaseClient();
    const { data, error } = await supabase
      .from("products")
      .insert({
        business_id: business.id,
        name: newProdName.trim(),
        price: priceNum,
        category: newProdCategory.trim() || "Основное",
        description: newProdDesc.trim(),
        item_type: newProdType,
        duration_label: newProdDuration.trim(),
        image_url: newProdImageUrl.trim(),
        gallery_urls: newProdGallery,
        is_available: true,
      })
      .select()
      .single();

    if (!error && data) {
      setProducts((prev) => [data as Product, ...prev]);
      setNewProdName("");
      setNewProdPrice("");
      setNewProdDesc("");
      setNewProdDuration("");
      setNewProdImageUrl("");
      setNewProdGallery([]);
      setAddProductOpen(false);
      showNotice("Позиция добавлена в каталог.");
    }
  };

  const toggleProduct = async (prod: Product) => {
    if (preview) { showNotice("Действие доступно в рабочем кабинете"); return; }
    const supabase = getSupabaseClient();
    const { error } = await supabase
      .from("products")
      .update({ is_available: !prod.is_available })
      .eq("id", prod.id);
    if (!error) {
      setProducts((prev) =>
        prev.map((p) => (p.id === prod.id ? { ...p, is_available: !p.is_available } : p))
      );
    }
  };

  const deleteProduct = async (id: string) => {
    if (preview) { showNotice("Действие доступно в рабочем кабинете"); return; }
    const supabase = getSupabaseClient();
    const { error } = await supabase.from("products").delete().eq("id", id);
    if (!error) {
      setProducts((prev) => prev.filter((p) => p.id !== id));
    }
  };

  const updateOrderStatus = async (orderId: string, status: OrderStatus) => {
    if (preview) { showNotice("Действие доступно в рабочем кабинете"); return; }
    const supabase = getSupabaseClient();
    const { error } = await supabase
      .from("orders")
      .update({ status })
      .eq("id", orderId);
    if (!error) {
      setOrders((prev) => prev.map((o) => (o.id === orderId ? { ...o, status } : o)));
      if (status === "cancelled" && accessToken) {
        fetch("/api/dashboard/cashback", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${accessToken}`,
          },
          body: JSON.stringify({ action: "refund_order", orderId }),
        })
          .then(() => {
            if (userId) loadBusinessData(userId);
          })
          .catch(() => {});
      }
    }
  };

  const updateOrderPaymentStatus = async (
    orderId: string,
    paymentStatus: PaymentStatus
  ) => {
    if (preview) { showNotice("Действие доступно в рабочем кабинете"); return; }
    const supabase = getSupabaseClient();
    const { error } = await supabase
      .from("orders")
      .update({ payment_status: paymentStatus })
      .eq("id", orderId);
    if (!error) {
      setOrders((prev) =>
        prev.map((o) =>
          o.id === orderId ? { ...o, payment_status: paymentStatus } : o
        )
      );
      if (previewReceiptOrder?.id === orderId) {
        setPreviewReceiptOrder({
          ...previewReceiptOrder,
          payment_status: paymentStatus,
        });
      }

      if (paymentStatus === "paid" && accessToken) {
        try {
          const cbRes = await fetch("/api/dashboard/cashback", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${accessToken}`,
            },
            body: JSON.stringify({ action: "award_order", orderId }),
          });
          const cbJson = await cbRes.json();
          const granted =
            Number(cbJson?.awarded || 0) + Number(cbJson?.welcomeAwarded || 0);
          if (userId) {
            await loadBusinessData(userId);
          }
          showNotice(
            granted > 0
              ? `Оплата подтверждена! Клиенту начислено +${formatKZT(granted)} кэшбэка`
              : "Оплата по заказу подтверждена!"
          );
          return;
        } catch {
          // fallback notice below
        }
      }

      showNotice(
        paymentStatus === "paid"
          ? "Оплата по заказу подтверждена!"
          : "Статус оплаты обновлён."
      );
    }
  };

  const handleSaveCashbackSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!accessToken) return;
    setSavingCashback(true);
    try {
      const res = await fetch("/api/dashboard/cashback", {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({
          cashback_enabled: cashbackEnabled,
          cashback_percent: Number(cashbackPercent || 5),
          cashback_max_redeem_percent: cashbackMaxRedeem,
          cashback_welcome_bonus: Number(cashbackWelcomeBonus || 0),
          cashback_expire_days: cashbackExpireDays,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        setUploadError(json.error || "Не удалось сохранить настройки кэшбэка");
      } else {
        setBusiness((prev) =>
          prev
            ? ({
                ...prev,
                cashback_enabled: json.settings.cashback_enabled,
                cashback_percent: json.settings.cashback_percent,
                cashback_max_redeem_percent: json.settings.cashback_max_redeem_percent,
                cashback_welcome_bonus: json.settings.cashback_welcome_bonus,
                cashback_expire_days: json.settings.cashback_expire_days,
              } as Business)
            : prev
        );
        showNotice("Настройки кэшбэка сохранены!");
      }
    } catch {
      setUploadError("Ошибка сети при сохранении кэшбэка");
    } finally {
      setSavingCashback(false);
    }
  };

  const openClientBonusModal = async (
    clientRow: ClientRecord & { bonus_balance?: number }
  ) => {
    setBonusModalClient(clientRow);
    setBonusModalMode("add");
    setBonusModalAmount("500");
    setBonusModalNote("");
    setBonusModalTransactions([]);
    if (!accessToken) return;
    setBonusModalLoading(true);
    try {
      const res = await fetch(
        `/api/dashboard/cashback?clientId=${encodeURIComponent(clientRow.id)}`,
        {
          headers: { Authorization: `Bearer ${accessToken}` },
        }
      );
      const json = await res.json();
      if (res.ok && Array.isArray(json.transactions)) {
        setBonusModalTransactions(json.transactions);
      }
    } catch {
      // ignore
    } finally {
      setBonusModalLoading(false);
    }
  };

  const manualBonusRequest = useRef<{ fingerprint: string; id: string } | null>(null);
  const handleSubmitManualBonus = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!accessToken || !bonusModalClient) return;
    const amt = Math.round(Number(bonusModalAmount || 0));
    if (amt <= 0) return;
    const fingerprint = JSON.stringify([bonusModalClient.id, bonusModalMode, amt, bonusModalNote.trim()]);
    if (manualBonusRequest.current?.fingerprint !== fingerprint) {
      manualBonusRequest.current = { fingerprint, id: crypto.randomUUID() };
    }
    setBonusModalSaving(true);
    try {
      const res = await fetch("/api/dashboard/cashback", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({
          action: "adjust_client",
          requestId: manualBonusRequest.current.id,
          clientId: bonusModalClient.id,
          mode: bonusModalMode,
          amount: amt,
          note: bonusModalNote.trim(),
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        setUploadError(json.error || "Не удалось изменить бонусы");
      } else {
        manualBonusRequest.current = null;
        const nextBal = Number(json.balanceAfter ?? 0);
        setBonusModalClient((prev) =>
          prev ? { ...prev, bonus_balance: nextBal } : prev
        );
        setClients((prev) =>
          prev.map((c) =>
            c.id === bonusModalClient.id
              ? ({ ...c, bonus_balance: nextBal } as ClientRecord)
              : c
          )
        );
        if (Array.isArray(json.transactions)) {
          setBonusModalTransactions(json.transactions);
        }
        setBonusModalNote("");
        showNotice(
          bonusModalMode === "add"
            ? `Начислено +${formatKZT(amt)} бонусов!`
            : `Списано −${formatKZT(amt)} бонусов!`
        );
      }
    } catch {
      setUploadError("Ошибка сети при изменении бонусов");
    } finally {
      setBonusModalSaving(false);
    }
  };

  const saveTelegramRecipients = async (nextList: TelegramOrderRecipient[]) => {
    if (!accessToken) return;
    setTgRecipientsSaving(true);
    setTgRecError("");
    setTgRecMessage("");
    try {
      const res = await fetch("/api/dashboard/order-recipients", {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({ recipients: nextList }),
      });
      const json = await res.json();
      if (!res.ok) {
        setTgRecError(json.error || "Не удалось сохранить получателей.");
      } else {
        setTgRecipients(json.recipients || nextList);
        setTgRecMessage("Список получателей обновлён!");
        setTimeout(() => setTgRecMessage(""), 3000);
      }
    } catch {
      setTgRecError("Ошибка сети при сохранении.");
    } finally {
      setTgRecipientsSaving(false);
    }
  };

  const handleAddTgRecipient = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanId = newRecChatId.trim();
    const cleanName = newRecName.trim() || "Менеджер";
    if (!cleanId) return;
    if (tgRecipients.some((r) => r.chat_id === cleanId)) {
      setTgRecError("Этот Telegram ID уже добавлен в список.");
      return;
    }
    const nextList: TelegramOrderRecipient[] = [
      ...tgRecipients,
      { id: `rec-${Date.now()}`, name: cleanName, chat_id: cleanId },
    ];
    await saveTelegramRecipients(nextList);
    setNewRecName("");
    setNewRecChatId("");
  };

  const handleRemoveTgRecipient = async (id: string) => {
    const nextList = tgRecipients.filter((r) => r.id !== id);
    await saveTelegramRecipients(nextList);
  };

  const handleTestTgRecipient = async (rec: TelegramOrderRecipient) => {
    if (!accessToken) return;
    setTestingChatId(rec.chat_id);
    setTgRecError("");
    setTgRecMessage("");
    try {
      const res = await fetch("/api/dashboard/order-recipients", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({ chatId: rec.chat_id, name: rec.name }),
      });
      const json = await res.json();
      if (!res.ok) {
        setTgRecError(json.error || "Не удалось отправить тест.");
      } else {
        setTgRecMessage(`Тестовое сообщение отправлено: ${rec.name}`);
        setTimeout(() => setTgRecMessage(""), 3500);
      }
    } catch {
      setTgRecError("Ошибка соединения при отправке теста.");
    } finally {
      setTestingChatId(null);
    }
  };

  const isSyntheticEmail =
    !userEmail ||
    (userEmail.startsWith("tg_") && userEmail.endsWith("@telegram.tiyin.kz"));

  const handleGenerateTelegramLinkCode = async () => {
    if (!accessToken) return;
    setGeneratingTgCode(true);
    setUploadError("");
    try {
      const res = await fetch("/api/auth/telegram-link-code", {
        method: "POST",
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        setUploadError(json.error || "Не удалось создать код для Telegram.");
        return;
      }
      setTgLinkCode(json.code || "");
      setTgDeepLink(json.deepLink || "");
    } catch {
      setUploadError("Ошибка соединения при создании кода.");
    } finally {
      setGeneratingTgCode(false);
    }
  };

  const handleLinkEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!accessToken) return;
    setLinkEmailError("");
    setLinkingEmail(true);
    try {
      const res = await fetch("/api/auth/link-email", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({
          email: linkEmailInput.trim(),
          password: linkPasswordInput,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setLinkEmailError(json.error || "Не удалось привязать почту.");
        return;
      }
      setLinkEmailInput("");
      setLinkPasswordInput("");
      showNotice(
        "Подтвердите адрес по ссылке в письме, затем войдите снова."
      );
    } catch {
      setLinkEmailError("Ошибка соединения с сервером.");
    } finally {
      setLinkingEmail(false);
    }
  };

  const handleLogout = async () => {
    if (preview) { showNotice("Действие доступно в рабочем кабинете"); return; }
    const supabase = getSupabaseClient();
    await supabase.auth.signOut();
    router.push("/");
  };

  if (loading) {
    return <Loading label="Загрузка кабинета…" />;
  }

  if (!business) {
    return (
      <div className="tiyin-business tb-page-center" onSubmitCapture={preview ? event => {
        event.preventDefault();
        event.stopPropagation();
        setCreateError("Предпросмотр · данные не отправлены");
      } : undefined}>
        <div className="ui-onboarding tb-content max-w-lg w-full">
          {preview && <a className="tb-muted underline" href="/design-system/business-preview">‹ К предпросмотру кабинета</a>}
          <div className="mb-5">
            <BrandLogo size="sm" />
          </div>
          <h1 className="text-2xl font-bold text-neutral-950 mb-1">
            Новая витрина
          </h1>
          <p className="text-sm text-slate-500 mb-4">
            Укажите название, сферу деятельности и город — ваша витрина, QR-код и
            брендированное приложение создадутся сразу.
          </p>

          <div className="mb-5 rounded-2xl border border-emerald-200/80 bg-emerald-50/70 p-3.5 text-xs text-emerald-950 space-y-1">
            <div className="font-bold text-emerald-900">
              {SAAS_BASE_TRIAL_MONTHS} месяца бесплатно · далее {formatKZT(SAAS_BASE_MONTHLY_PRICE)}/мес (Бизнес PRO 4 990 ₸ — 1 мес. бесплатно)
            </div>
            <p className="text-[11px] text-emerald-800 leading-relaxed">
              Мы не берем процент с ваших продаж. Приложение на главный экран телефона с
              вашим логотипом доступно клиентам сразу.
            </p>
          </div>

          <form onSubmit={handleCreateBusiness} className="space-y-4">
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                Название компании
              </label>
              <input
                type="text"
                value={createName}
                onChange={(e) => {
                  setCreateName(e.target.value);
                  setCreateSlug(slugify(e.target.value));
                }}
                placeholder="Например: Ameli Shop"
                className="w-full px-4 py-3 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-neutral-900"
                required
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Сфера деятельности
                </label>
                <select
                  value={createCategory}
                  onChange={(e) => setCreateCategory(e.target.value)}
                  className="w-full px-3.5 py-3 rounded-xl border border-slate-300 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-neutral-900"
                >
                  {BUSINESS_CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Город (Казахстан)
                </label>
                <select
                  value={createCity}
                  onChange={(e) => setCreateCity(e.target.value)}
                  className="w-full px-3.5 py-3 rounded-xl border border-slate-300 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-neutral-900"
                >
                  {KZ_CITIES.map((city) => (
                    <option key={city} value={city}>
                      {city}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                Короткий адрес вашей витрины (на латинице)
              </label>
              <div className="flex items-center rounded-xl border border-slate-300 overflow-hidden bg-slate-50">
                <span className="px-3 text-xs text-slate-500 truncate max-w-[160px]">
                  {origin.replace(/^https?:\/\//, "")}/
                </span>
                <input
                  type="text"
                  value={createSlug}
                  onChange={(e) => setCreateSlug(slugify(e.target.value))}
                  placeholder="ameli-shop"
                  className="flex-1 px-3 py-3 bg-white text-sm focus:outline-none"
                  required
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                Кратко о ваших услугах
              </label>
              <input
                type="text"
                value={createTagline}
                onChange={(e) => setCreateTagline(e.target.value)}
                placeholder="Авторские букеты, стоматология, автосервис..."
                className="w-full px-4 py-3 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-neutral-900"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Юридическое название (ИП / ТОО)
                </label>
                <input
                  type="text"
                  value={createLegalName}
                  onChange={(e) => setCreateLegalName(e.target.value)}
                  placeholder="Напр. ИП «Ameli»"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-neutral-900"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  ИИН / БИН (12 цифр)
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={12}
                  value={createBinIin}
                  onChange={(e) =>
                    setCreateBinIin(e.target.value.replace(/\D/g, "").slice(0, 12))
                  }
                  placeholder="123456789012"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-neutral-900"
                />
              </div>
            </div>

            <label className="flex items-start gap-2.5 text-xs text-slate-600 cursor-pointer pt-1">
              <input
                type="checkbox"
                checked={createOfferAccepted}
                onChange={(e) => setCreateOfferAccepted(e.target.checked)}
                className="w-4 h-4 mt-0.5 rounded border-slate-300 accent-neutral-950 shrink-0"
                required
              />
              <span className="leading-relaxed">
                Я принимаю условия{" "}
                <Link href="/offer" target="_blank" className="font-semibold text-neutral-950 underline">
                  Оферты SaaS для бизнеса (v3.0)
                </Link>{" "}
                и{" "}
                <Link href="/privacy" target="_blank" className="font-semibold text-neutral-950 underline">
                  Политики конфиденциальности
                </Link>
                , даю согласие на обработку и трансграничную передачу ПД (Telegram, Google AI) и подтверждаю, что не буду размещать запрещённые в РК товары.
              </span>
            </label>

            {createError && (
              <div className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-xl px-3.5 py-2.5">
                {createError}
              </div>
            )}

            <button
              type="submit"
              disabled={creating}
              className="tb-primary w-full"
            >
              {creating ? "Создаем..." : "Создать кабинет и витрину"}
            </button>
          </form>
        </div>
      </div>
    );
  }

  const handleCreateTrackingLink = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newTrackLabel.trim();
    if (!trimmed) {
      setTrackLinkError("Введите название для ссылки (например: TikTok или Instagram)");
      return;
    }
    if (!accessToken) return;
    setCreatingTrackLink(true);
    setTrackLinkError("");
    try {
      const res = await fetch("/api/dashboard/tracking-links", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({ label: trimmed }),
      });
      const json = await res.json();
      if (!res.ok) {
        setTrackLinkError(json.error || "Не удалось создать ссылку");
      } else if (json.link) {
        setTrackingLinks((prev) => [json.link, ...prev]);
        setNewTrackLabel("");
        showNotice(`Ссылка «${json.link.label}» создана`);
      }
    } catch {
      setTrackLinkError("Ошибка сети при создании ссылки");
    } finally {
      setCreatingTrackLink(false);
    }
  };

  const handleDeleteTrackingLink = async (linkId: string) => {
    if (!accessToken) return;
    try {
      const res = await fetch(
        `/api/dashboard/tracking-links?id=${encodeURIComponent(linkId)}`,
        {
          method: "DELETE",
          headers: { Authorization: `Bearer ${accessToken}` },
        }
      );
      if (res.ok) {
        setTrackingLinks((prev) => prev.filter((item) => item.id !== linkId));
      }
    } catch {
      // ignore
    }
  };

  const openCreateInvoiceModal = () => {
    setNewInvoiceTitle("");
    setNewInvoiceAmount("");
    setNewInvoiceComment("");
    setNewInvoiceDelivery(invDeliveryEnabled);
    setInvoiceFormError("");
    setCreatedInvoiceResult(null);
    setInvoiceModalOpen(true);
  };

  const handleCreateInvoice = async (e: React.FormEvent) => {
    e.preventDefault();
    const title = newInvoiceTitle.trim();
    const amountNum = Math.round(Number(newInvoiceAmount || 0));
    if (!title) {
      setInvoiceFormError("Укажите, за что оплата");
      return;
    }
    if (!Number.isFinite(amountNum) || amountNum < 100) {
      setInvoiceFormError("Укажите сумму от 100 ₸");
      return;
    }
    if (!accessToken) return;

    setCreatingInvoice(true);
    setInvoiceFormError("");
    try {
      const res = await fetch("/api/dashboard/invoices", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({
          title,
          amount: amountNum,
          comment: newInvoiceComment.trim(),
          deliveryEnabled: newInvoiceDelivery,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.invoice) {
        setInvoiceFormError(json.error || "Не удалось создать счёт");
      } else {
        setCreatedInvoiceResult({
          code: json.invoice.code,
          title: json.invoice.title,
          amount: Number(json.invoice.amount),
        });
        showNotice(`Счёт ${json.invoice.code} создан`);
        if (userId) {
          loadBusinessData(userId);
        }
      }
    } catch {
      setInvoiceFormError("Ошибка сети при создании счёта");
    } finally {
      setCreatingInvoice(false);
    }
  };

  const handleDeleteInvoiceByCode = async (orderId: string, invoiceCode: string) => {
    if (!accessToken) return;
    try {
      const res = await fetch(
        `/api/dashboard/invoices?code=${encodeURIComponent(invoiceCode)}`,
        {
          method: "DELETE",
          headers: { Authorization: `Bearer ${accessToken}` },
        }
      );
      if (res.ok) {
        setOrders((prev) => prev.filter((o) => o.id !== orderId));
        showNotice(`Счёт ${invoiceCode} удалён`);
      }
    } catch {
      // ignore
    }
  };

  const handleToggleSound = () => {
    if (preview) { showNotice("Действие доступно в рабочем кабинете"); return; }
    setSoundEnabled((prev) => {
      const next = !prev;
      if (typeof window !== "undefined") {
        window.localStorage.setItem("tiyin_order_sound", next ? "on" : "off");
      }
      if (next) {
        playOrderChime(true);
      }
      return next;
    });
  };

  const handleEnableDevicePush = async () => {
    if (preview) { showNotice("Действие доступно в рабочем кабинете"); return; }
    if (!accessToken) return;
    setPushError("");
    setPushNotice("");

    if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
      setPushError(
        isIosBrowserNotInstalled
          ? "На iPhone сначала нажмите «Поделиться» внизу Safari → «На экран «Домой»», откройте приложение с рабочего стола и повторите."
          : "Этот браузер не поддерживает Web Push уведомления."
      );
      return;
    }

    setPushSubscribing(true);
    try {
      const perm = await Notification.requestPermission();
      setPushPermission(perm);
      if (perm !== "granted") {
        setPushError("Разрешение на уведомления отклонено в настройках браузера или телефона.");
        setPushSubscribing(false);
        return;
      }

      let pubKey = pushVapidPublicKey;
      if (!pubKey) {
        const keyRes = await fetch("/api/dashboard/push", {
          headers: { Authorization: `Bearer ${accessToken}` },
        });
        const keyJson = await keyRes.json();
        pubKey = keyJson.publicKey || "";
        if (pubKey) setPushVapidPublicKey(pubKey);
      }

      if (!pubKey) {
        setPushError("Не удалось получить ключ пуш-сервера. Выполните SQL-миграцию в Supabase.");
        setPushSubscribing(false);
        return;
      }

      const reg = await navigator.serviceWorker.register("/sw.js", { scope: "/" });
      await navigator.serviceWorker.ready;

      let sub = await reg.pushManager.getSubscription();
      if (!sub) {
        const appServerKey = urlBase64ToUint8Array(pubKey);
        sub = await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: appServerKey.buffer as ArrayBuffer,
        });
      }

      const subJson = sub.toJSON();
      const saveRes = await fetch("/api/dashboard/push", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({
          subscription: subJson,
          deviceLabel: detectDeviceLabel(),
        }),
      });
      const saveJson = await saveRes.json();
      if (!saveRes.ok || !saveJson.ok) {
        setPushError(saveJson.error || "Не удалось сохранить подписку устройства.");
      } else {
        setCurrentDeviceSubscribed(true);
        setPushNotice("Пуш-уведомления со звуком включены на этом устройстве!");
        playOrderChime(true);
        await loadPushSettings(accessToken);
      }
    } catch (err) {
      setPushError(
        err instanceof Error
          ? err.message
          : "Не удалось подключить пуш-уведомления на устройстве."
      );
    } finally {
      setPushSubscribing(false);
    }
  };

  const handleTestDevicePush = async () => {
    if (!accessToken) return;
    setPushTesting(true);
    setPushError("");
    setPushNotice("");
    try {
      const res = await fetch("/api/dashboard/push", {
        method: "PUT",
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        setPushError(json.error || "Не удалось отправить тестовый пуш.");
      } else {
        setPushNotice(`Тестовый пуш отправлен на устройств: ${json.sentCount}`);
        playOrderChime(true);
      }
    } catch {
      setPushError("Ошибка сети при отправке тестового пуша.");
    } finally {
      setPushTesting(false);
    }
  };

  const handleRemovePushDevice = async (subId: string) => {
    if (!accessToken) return;
    try {
      const res = await fetch(
        `/api/dashboard/push?id=${encodeURIComponent(subId)}`,
        {
          method: "DELETE",
          headers: { Authorization: `Bearer ${accessToken}` },
        }
      );
      if (res.ok) {
        setPushSubscriptions((prev) => prev.filter((item) => item.id !== subId));
        await loadPushSettings(accessToken);
      }
    } catch {
      // ignore
    }
  };

  const publicUrl = `${origin}/${business.slug}`;
  const qrPublicUrl = `${publicUrl}?ref=qr`;
  const billingInfo = getBillingStatus(business);
  const formattedActiveUntil = billingInfo.activeUntil.toLocaleDateString("ru-RU", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
  const activeOrders = orders.filter(
    (o) => o.status === "new" || o.status === "in_progress"
  );
  const newOrdersCount = orders.filter((o) => o.status === "new").length;
  const analysisOrders = activeTab === "analytics" ? ordersInPeriod(orders,analyticsPeriod) : [];
  const periodOrders = ordersInPeriod(orders, revenuePeriod);
  const completedRevenue = periodOrders
    .filter((o) => o.status !== "cancelled")
    .reduce((sum, o) => sum + (o.total_price || 0), 0);

  const checksCount = orders.filter(order => order.payment_status === "pending_review").length;
  const filteredOrders = orders.filter(order =>
    (orderSourceFilter === "all" || (order.source || "web") === orderSourceFilter) &&
    (orderFocus === null || (orderFocus === "new" ? order.status === "new" : order.payment_status === (orderFocus === "paid" ? "paid" : "pending_review")))
  );

  const openOrders = (focus: typeof orderFocus = null, subTab: typeof ordersSubTab = "orders") => {
    setTrail([]);
    setActiveTab("orders");
    setOrdersSubTab(subTab);
    setOrderFocus(focus);
    setOrderSourceFilter("all");
    setShowOrdersArchive(false);
  };

  const hasPaymentConfigured =
    Boolean(business.kaspi_pay_link?.trim()) ||
    Boolean(business.halyk_enabled) ||
    Boolean(business.halyk_api_enabled) ||
    Boolean(business.freedom_api_enabled);
  const hasContactsConfigured = Boolean(
    business.phone?.trim() ||
      business.whatsapp?.trim() ||
      business.telegram?.trim() ||
      business.instagram?.trim()
  );

  const navItems: {
    id: MainTab;
    label: string;
    icon: React.ReactNode;
    badge?: number;
  }[] = [
    { id: "home", label: "Главная", icon: <Home className="w-5 h-5" /> },
    {id:"finance",label:"Финансы",icon:<WalletCards/>},
    {
      id: "orders",
      label: "Входящие",
      icon: <Inbox className="w-5 h-5" />,
      badge: newOrdersCount > 0 ? newOrdersCount : undefined,
    },

    { id: "services", label: "Сервисы", icon: <LayoutGrid className="w-5 h-5" /> },
  ];

  const switchScreen=(tab:MainTab)=>{
    if(tab===activeTab)return;
    offsets.current.set(activeTab,window.scrollY);
    scrollTarget.current=offsets.current.get(tab)??0;
    setActiveTab(tab);
  };
  const showAlertOrders = (focus: "checks" | "new") => {
    remember();
    setOrderFocus(focus);
    setOrderSourceFilter("all");
    setShowOrdersArchive(false);
    setOrdersSubTab("orders");
    setActiveTab("orders");
  };
  const handleSelectMainTab = (tab: MainTab) => {
    if(tab==="orders" && nested){
      setOrdersSubTab("orders");
      setOrderFocus(null);
      setOrderSourceFilter("all");
      setShowOrdersArchive(false);
    }
    setTrail([]);
    switchScreen(tab);
    setUploadError("");
  };

  return (
    <div className="tiyin-business business-workspace min-h-screen flex flex-col md:flex-row" onSubmitCapture={preview ? event => {
      event.preventDefault();
      event.stopPropagation();
      showNotice("Демонстрационный режим · данные не отправлены");
    } : undefined} onClickCapture={preview ? event => {
      const link = (event.target as HTMLElement).closest<HTMLAnchorElement>("a[href]");
      if (link && !link.pathname.startsWith("/design-system/business-preview")) {
        event.preventDefault();
        event.stopPropagation();
        showNotice("В рабочем кабинете открывается связанный модуль");
      }
    } : undefined}>
      {!preview && <TelegramMiniAppInit />}
      {/* DESKTOP COLLAPSIBLE ICON-RAIL SIDEBAR (APPLE CLASSIC) */}
      <aside
        className={`hidden md:flex md:flex-col bg-[#FBFBFD] border-r border-[#E5E5EA] sticky top-0 h-screen justify-between shrink-0 transition-all duration-200 ${
          sidebarExpanded ? "w-64" : "w-20"
        }`}
      >
        <div className="p-3">
          <div
            className={`flex items-center mb-6 px-1 pt-1 ${
              sidebarExpanded ? "justify-between" : "flex-col gap-3"
            }`}
          >
            <Link href="/" title="На главную TIYIN OS" className="tiyin-press">
              {sidebarExpanded ? (
                <BrandLogo size="sm" />
              ) : (
                <TiyinLogo variant="app-icon" size="sm" />
              )}
            </Link>

            <button
              type="button"
              onClick={() => setSidebarExpanded((prev) => !prev)}
              className="p-2 rounded-xl text-slate-500 hover:text-neutral-950 hover:bg-slate-100 transition"
              title={sidebarExpanded ? "Свернуть меню" : "Развернуть меню"}
            >
              {sidebarExpanded ? (
                <PanelLeftClose className="w-5 h-5" />
              ) : (
                <PanelLeftOpen className="w-5 h-5" />
              )}
            </button>
          </div>

          {sidebarExpanded && (
            <div className="mb-5 p-3 rounded-2xl bg-slate-50 border border-slate-200/80">
              <div className="font-bold text-sm text-neutral-950 truncate">
                {business.name}
              </div>
              <div className="text-[11px] text-slate-500 truncate mt-0.5">
                {business.city} • {business.category}
              </div>
            </div>
          )}

          <nav className="tb-sidebar-nav space-y-1.5" aria-label="Разделы кабинета">
            {navItems.map((item) => {
              const active = selectedTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  aria-current={active ? "page" : undefined}
                  onClick={() => handleSelectMainTab(item.id)}
                  title={!sidebarExpanded ? item.label : undefined}
                  className={`relative w-full flex items-center rounded-2xl transition font-semibold text-sm ${
                    sidebarExpanded
                      ? "justify-between px-3.5 py-3"
                      : "justify-center py-3"
                  } ${
                    active
                      ? "bg-[#1D1D1F] text-white"
                      : "text-[#424245] hover:bg-[#E5E5EA]/60 hover:text-tiyin-ink"
                  }`}
                >
                  <span className="flex items-center gap-3">
                    {item.icon}
                    {sidebarExpanded && <span>{item.label}</span>}
                  </span>

                  {item.badge && sidebarExpanded && (
                    <span className="px-2 py-0.5 text-[11px] rounded-full bg-red-500 text-white">
                      {item.badge}
                    </span>
                  )}
                  {item.badge && !sidebarExpanded && (
                    <span className="absolute top-1.5 right-2.5 w-2.5 h-2.5 rounded-full bg-red-500 ring-2 ring-white" />
                  )}
                </button>
              );
            })}
          </nav>
        </div>

        <div className="p-3 border-t border-slate-100 space-y-1.5">
          <button
            type="button"
            onClick={openCreateInvoiceModal}
            title={!sidebarExpanded ? "Выставить счёт на оплату" : undefined}
            className={`w-full flex items-center rounded-2xl bg-[#1D1D1F] hover:bg-[#2C2C2E] text-white text-sm font-semibold transition ${
              sidebarExpanded ? "justify-center gap-2 px-3 py-2.5" : "justify-center py-2.5"
            }`}
          >
            <Receipt className="w-4 h-4" />
            {sidebarExpanded && <span>Выставить счёт</span>}
          </button>

          <Link
            href={`/${business.slug}`}
            target="_blank"
            title={!sidebarExpanded ? "Открыть витрину" : undefined}
            className={`w-full flex items-center rounded-2xl bg-slate-100 hover:bg-slate-200 text-neutral-900 text-sm font-medium transition ${
              sidebarExpanded ? "justify-center gap-2 px-3 py-2.5" : "justify-center py-2.5"
            }`}
          >
            <ExternalLink className="w-4 h-4" />
            {sidebarExpanded && <span>Витрина</span>}
          </Link>

          <button
            type="button"
            onClick={handleLogout}
            title={!sidebarExpanded ? "Выйти" : undefined}
            className={`w-full flex items-center rounded-2xl text-slate-500 hover:bg-slate-100 text-xs font-medium transition ${
              sidebarExpanded ? "justify-center gap-2 px-3 py-2.5" : "justify-center py-2.5"
            }`}
          >
            <LogOut className="w-4 h-4" />
            {sidebarExpanded && <span>Выйти</span>}
          </button>
        </div>
      </aside>

      {/* MOBILE TOP APP BAR (APPLE FROSTED HEADER) */}
      {activeTab !== "home" && <header className="tb-mobile-header md:hidden bg-white/85 backdrop-blur-xl border-b border-[#E5E5EA] px-4 h-14 flex items-center justify-between sticky top-0 z-30">
        <div className="flex items-center gap-2.5 min-w-0">
          <Link
            href="/"
            aria-label="TIYIN OS"
            className="shrink-0 tiyin-press"
          >
            <TiyinLogo variant="icon" size="sm" />
          </Link>
          <div className="min-w-0">
            <div className="font-semibold text-[15px] text-tiyin-ink truncate leading-tight tracking-[-0.02em]">
              {business.name}
            </div>
            <div className="text-[11px] text-tiyin-muted font-normal truncate leading-tight">
              {business.city}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={handleToggleSound}
            title={soundEnabled ? "Звук уведомлений включён" : "Звук уведомлений выключен"}
            className={`p-2 rounded-full border transition tiyin-press ${
              soundEnabled
                ? "bg-tiyin-bg border-[#E5E5EA] text-tiyin-ink"
                : "bg-tiyin-bg border-[#E5E5EA] text-tiyin-muted"
            }`}
          >
            {soundEnabled ? (
              <Volume2 className="w-3.5 h-3.5 text-[#0071E3]" />
            ) : (
              <VolumeX className="w-3.5 h-3.5" />
            )}
          </button>

          <button
            type="button"
            onClick={openCreateInvoiceModal}
            aria-label="Выставить счёт"
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-[#1D1D1F] hover:bg-[#2C2C2E] text-white text-xs font-semibold tiyin-press"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Счёт</span>
          </button>

          <Link
            href={`/${business.slug}`}
            target="_blank"
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-tiyin-bg hover:bg-[#E5E5EA]/80 border border-[#E5E5EA] text-tiyin-ink text-xs font-semibold tiyin-press"
          >
            <span>Витрина</span>
            <ArrowUpRight className="w-3.5 h-3.5 text-tiyin-muted" />
          </Link>
        </div>
      </header>}

      {/* FLOATING WHATSAPP / iOS-STYLE TOP HEADS-UP NOTIFICATION BANNER */}
      {liveAlertBanner && (
        <div
          style={{ top: "max(12px, env(safe-area-inset-top))" }}
          className="fixed left-3 right-3 sm:left-1/2 sm:right-auto sm:-translate-x-1/2 sm:w-full sm:max-w-[430px] z-[120]"
        >
          <div
            onClick={() => {
              openOrders();
              setOrdersSubTab("orders");
              setLiveAlertBanner(null);
            }}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                openOrders();
                setOrdersSubTab("orders");
                setLiveAlertBanner(null);
              }
            }}
            className="w-full text-left bg-[#1C1C1E]/95 backdrop-blur-2xl text-white p-3.5 rounded-[22px] border border-white/15 shadow-[0_18px_40px_rgba(0,0,0,0.32)] flex items-start gap-3 cursor-pointer active:scale-[0.99] transition"
          >
            <div className="w-10 h-10 rounded-[12px] bg-[#34C759] text-white flex items-center justify-center shrink-0 mt-0.5 shadow-sm">
              <BellRing className="w-5 h-5" />
            </div>

            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold uppercase tracking-wider text-[#34C759]">
                  {liveAlertBanner.badge}
                </span>
                <span className="text-[11px] text-white/50 shrink-0">
                  {liveAlertBanner.createdAtLabel || "сейчас"}
                </span>
              </div>
              <div className="text-[14px] font-bold text-white leading-snug truncate mt-0.5">
                {liveAlertBanner.title}
              </div>
              <div className="text-xs text-white/80 truncate mt-0.5">
                {liveAlertBanner.subtitle}
              </div>
              {liveAlertBanner.itemsPreview && (
                <div className="text-[11px] text-white/55 truncate mt-0.5">
                  {liveAlertBanner.itemsPreview}
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setLiveAlertBanner(null);
              }}
              aria-label="Закрыть уведомление"
              className="p-1.5 rounded-full bg-white/10 hover:bg-white/20 text-white/75 hover:text-white shrink-0 transition"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* MAIN CONTENT AREA */}
      <main className="tb-content flex-1 w-full max-w-[960px] mx-auto px-4 pt-4 pb-28 md:py-8 md:px-8">

        {preview && <p className="tb-preview-label">Предпросмотр · демонстрационные данные <a className="underline" href="/design-system/business-preview?state=create">Первый запуск</a></p>}
        {saveNotice && (
          <div role="status" className="ui-notice">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{saveNotice}</span>
          </div>
        )}

        {uploadError && (
          <div role="alert" className="mb-4 bg-red-50 text-red-700 text-sm px-4 py-3 rounded-2xl">
            {uploadError}
          </div>
        )}

        {nested && <button type="button" className="service-back" onClick={goBack}><ChevronLeft size={18}/>Назад</button>}
        {activeTab === "services" && <div className="tb-stack">
          <header className="tb-row workspace-header service-heading"><h1 className="tb-grow">Сервисы</h1><button type="button" className="tb-icon" aria-label="Профиль и настройки" onClick={() => openSettings("menu")}><CircleUserRound size={22} /></button></header>
          <ServiceGrid details={{
            products: dataErrors.products ? undefined : `Товары и услуги · ${products.length}`,
            crm: dataErrors.clients ? undefined : `База клиентов · ${clients.length}`,
            payments: !dataErrors.orders && checksCount ? `Чеки на проверку · ${checksCount}` : undefined,
            delivery: business.delivery_enabled ? "Доставка включена" : "Доставка выключена",
            analytics: dataErrors.orders ? undefined : `Заказы · ${orders.length}`,
            ai: homeServices.ai ? "AI включён" : undefined,
          }} open={key => {
            if (key === "crm") {
              remember();
              setOrdersSubTab("clients");
              setActiveTab("orders");
            } else if (key === "catalog" || key === "products" || key === "analytics") {
              remember();
              setCatalogPanel("editor");
              setActiveTab(key);
            } else openSettings(key);
          }}/>
        </div>}
        {activeTab === "products" && <ProductLibrary products={products} query={productQuery}
          preview={!!preview} search={setProductQuery} error={dataErrors.products}
          storefront={() => {remember();setCatalogPanel("editor");setActiveTab("catalog");}}
          edit={id => {
            remember();
            setEditProductId(id);
            setAddProductOpen(!id);
            setCatalogPanel("editor");
            setActiveTab("catalog");
          }}/>}
        {activeTab === "analytics" && <div className="tb-stack">
          <h1>Аналитика</h1>
          {dataErrors.orders ? <p role="alert">Не удалось загрузить заказы.</p> : <>
            <Summary kind="analytics" title={formatKZT(analysisOrders.reduce((sum,o) => o.status === "cancelled" ? sum : sum + o.total_price,0))}>Сумма заказов без отменённых</Summary>
            {periodPicker(analyticsPeriod,setAnalyticsPeriod)}
            <h2>Источники заказов</h2>
            <Card>
              {!analysisOrders.length && <p className="tb-muted">За этот период заказов нет.</p>}
              {Array.from(new Set(analysisOrders.map(o => o.source || "web"))).map(source => {
                const group = analysisOrders.filter(o => (o.source || "web") === source);
                return <div key={source} className="tb-row">
                  <span className="tb-grow">{SOURCE_LABELS[source]?.label || source}</span>
                  <span className="tb-muted">Заказов · {group.length}</span>
                  <strong>{formatKZT(group.reduce((sum,o) => o.status === "cancelled" ? sum : sum + o.total_price,0))}</strong>
                </div>;
              })}
            </Card>
          </>}
          <div className="tb-card tb-menu"><MenuRow icon={<BarChart3/>} title="Переходы на витрину" description="Статистика ссылок и QR" onClick={() => openSettings("share")} /></div>
        </div>}
        <Finance key={business.id} active={activeTab==="finance"||activeTab==="ledger"} history={activeTab==="ledger"}
          entries={entries} settings={savedPayment} labels={SOURCE_LABELS} error={dataErrors.orders} create={openCreateInvoiceModal}
          open={target=>{
            remember();
            if(target==="history")setActiveTab("ledger");
            else if(target==="invoice"){
              setOrdersSubTab("orders");setOrderSourceFilter("invoice");setOrderFocus(null);setShowOrdersArchive(false);setActiveTab("orders");
            } else {setActiveTab("settings");setSettingsSection("payments");setPaymentPanel(target);}
          }}/>
        {["orders","connect","alerts"].includes(activeTab)&&<div className="ui-segments inbox-tabs" role="group" aria-label="Входящие">
          {(["orders","connect","alerts"] as const).map((id,i)=><button key={id} aria-pressed={activeTab===id} onClick={()=>switchScreen(id)}>{["Заказы","Сообщения","Уведомления"][i]}</button>)}
        </div>}
        {activeTab==="alerts"&&<div className="tb-stack">
          <h1>Уведомления</h1>
          <div className="tb-card tb-menu">
            {dataErrors.orders?<p role="alert">Не удалось загрузить события</p>:<>
              <MenuRow icon={<ShoppingBag/>} title="Новые заказы" count={newOrdersCount} onClick={()=>showAlertOrders("new")}/>
              <MenuRow icon={<Receipt/>} title="Чеки на проверку" count={checksCount} onClick={()=>showAlertOrders("checks")}/>
            </>}
            <MenuRow icon={<Bell/>} title="Настройки уведомлений" onClick={()=>openSettings("account")}/>
          </div>
        </div>}
        {/* TAB 1: HOME */}
        {activeTab === "home" && (
          <div className="tb-stack">
            <header className="tb-row workspace-header">
              <Link href="/" aria-label="TIYIN OS"><TiyinLogo variant="icon" size="md" /></Link>
              <div className="tb-grow"><h1 className="truncate">{business.name}</h1>
                <p className="tb-muted truncate">{[business.city, business.category].filter(Boolean).join(" · ")}</p></div>
              <button type="button" className="tb-icon" aria-label="Уведомления" onClick={() => openSettings("account")}><Bell size={20} /></button>
              <button type="button" className="tb-icon" aria-label="Профиль и настройки" onClick={() => openSettings("menu")}><CircleUserRound size={22} /></button>
            </header>
            {(billingInfo.status === "expiring_soon" ||
              billingInfo.status === "grace" ||
              billingInfo.status === "overdue") && (
              <div
                className={`rounded-3xl p-4 sm:p-5 border shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                  billingInfo.status === "overdue"
                    ? "bg-red-50 border-red-200 text-red-950"
                    : "bg-amber-50 border-amber-200 text-amber-950"
                }`}
              >
                <div className="space-y-1">
                  <div className="font-bold text-sm">
                    {billingInfo.status === "expiring_soon"
                      ? `Бесплатный период заканчивается ${formattedActiveUntil} (осталось ${Math.max(
                          0,
                          billingInfo.daysLeft
                        )} дн.)`
                      : `Срок действия тарифа истек ${formattedActiveUntil}`}
                  </div>
                  <p className="text-xs opacity-85">
                    Продлите кабинет за {formatKZT(BASE_PLAN_MONTHLY_PRICE)}/мес (или
                    выгодно сразу за год) — мы по-прежнему берем 0% комиссии с ваших продаж.
                  </p>
                </div>
                <a
                  href="https://t.me/tiyinkz"
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center justify-center px-4 py-2.5 rounded-xl bg-neutral-950 text-white text-xs font-semibold shrink-0 hover:bg-neutral-800 transition"
                >
                  Продлить в Telegram
                </a>
              </div>
            )}
            <section className="workspace-summary" aria-label="Выручка">
              <div className="tb-row flex-wrap">
                <span className="tb-muted tb-grow">Выручка по заказам</span>
              </div>
              <div className="tb-amount">{formatKZT(completedRevenue)}</div>
              <div>
                <div className="tb-period" role="group" aria-label="Период выручки">
                  {revenuePeriods.map(period => <button key={period.id} type="button"
                    aria-pressed={period.id === revenuePeriod} onClick={() => setRevenuePeriod(period.id)}>{period.label}</button>)}
                </div>
              </div>
              <div className="tb-summary-metrics">
                <Metrics items={[
                  { value: periodOrders.length, label: "Заказов" },
                  { value: periodOrders.filter(order => order.status === "done").length, label: "Завершено" },
                  { value: activeOrders.length, label: "В работе сейчас" },
                ]} />
              </div>
            </section>
            <div className="workspace-actions">
              <button type="button" onClick={() => { remember(); setCatalogPanel("editor"); setActiveTab("catalog"); setAddProductOpen(true); }}><PlusCircle/>Добавить</button>
              <button type="button" onClick={() => { remember(); setCatalogPanel("links"); setActiveTab("catalog"); }}><QrCode/>Мой QR</button>
              <button type="button" onClick={() => openSettings("cashback")}><Gift/>Бонусы</button>
              <button type="button" onClick={() => openSettings("payments")}><CreditCard/>Оплата</button>
            </div>
            <h2 className="tb-section">Требуют внимания</h2>
            <div className="tb-card tb-menu">
              <MenuRow icon={<ShoppingBag />} title="Новые заказы" count={newOrdersCount} onClick={() => openOrders("new")} />
              <MenuRow icon={<Receipt />} title="Чеки на проверку" count={checksCount} onClick={() => openOrders("checks")} />
            </div>
            {(homeServices.own || business.delivery_api_enabled || visitStats.totalVisits > 0 || homeServices.ai) && (
              <><h2 className="tb-section">Сервисы</h2><div className="tb-grid workspace-services">
                {homeServices.own && <Card><MenuRow icon={<Truck />} title="TIYIN Доставка" description="Диспетчерская и свои курьеры" href={preview ? "/design-system/business-preview/delivery" : "/delivery"} /></Card>}
                {business.delivery_api_enabled && <Card><MenuRow icon={<Truck />} title="Яндекс Доставка" description="Управление подключением" onClick={() => { openSettings("delivery"); setDeliveryPanel("yandex"); }} /></Card>}
                {visitStats.totalVisits > 0 && <Card><MenuRow icon={<BarChart3 />} title="Статистика витрины" description="Источники переходов" onClick={() => openSettings("share")} /></Card>}
                {homeServices.ai && <Card><MenuRow icon={<Sparkles />} title="TIYIN AI" description="Диалоги и настройки ассистента" onClick={() => openSettings("ai")} /></Card>}
              </div></>
            )}

            {/* CLASSIC iOS GROUPED QUICK LAUNCH CHECKLIST */}
            {(products.length === 0 || !hasPaymentConfigured || !hasContactsConfigured) && (
              <div className="ui-panel shadow-[0_1px_2px_rgba(0,0,0,0.03)] overflow-hidden">
                <div className="px-5 py-3.5 border-b border-[#E5E5EA]/70 flex items-center justify-between gap-2">
                  <div className="text-[15px] font-semibold text-tiyin-ink tracking-[-0.015em]">
                    Быстрый запуск витрины
                  </div>
                  <span className="text-[11px] font-medium text-tiyin-muted">
                    Настройка
                  </span>
                </div>
                <div className="divide-y divide-[#E5E5EA]/70">
                  {products.length === 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        remember();
                        setActiveTab("catalog");
                        setCatalogPanel("editor");
                        setAddProductOpen(true);
                      }}
                      className="w-full flex items-center justify-between gap-3 px-5 py-3.5 hover:bg-[#F5F5F7]/70 transition text-left"
                    >
                      <span className="flex items-center gap-3 min-w-0">
                        <span className="w-6 h-6 rounded-full bg-[#1D1D1F] text-white text-[11px] font-bold flex items-center justify-center shrink-0">
                          1
                        </span>
                        <span className="text-[13.5px] font-medium text-tiyin-ink">
                          Добавьте первые товары или услуги с фото
                        </span>
                      </span>
                      <ChevronRight className="w-4 h-4 text-[#C7C7CC] shrink-0" />
                    </button>
                  )}
                  {!hasPaymentConfigured && (
                    <button
                      type="button"
                      onClick={() => openSettings("payments")}
                      className="w-full flex items-center justify-between gap-3 px-5 py-3.5 hover:bg-[#F5F5F7]/70 transition text-left"
                    >
                      <span className="flex items-center gap-3 min-w-0">
                        <span className="w-6 h-6 rounded-full bg-[#1D1D1F] text-white text-[11px] font-bold flex items-center justify-center shrink-0">
                          2
                        </span>
                        <span className="text-[13.5px] font-medium text-tiyin-ink">
                          Подключите Kaspi Pay или Halyk Bank
                        </span>
                      </span>
                      <ChevronRight className="w-4 h-4 text-[#C7C7CC] shrink-0" />
                    </button>
                  )}
                  {!hasContactsConfigured && (
                    <button
                      type="button"
                      onClick={() => openSettings("contacts")}
                      className="w-full flex items-center justify-between gap-3 px-5 py-3.5 hover:bg-[#F5F5F7]/70 transition text-left"
                    >
                      <span className="flex items-center gap-3 min-w-0">
                        <span className="w-6 h-6 rounded-full bg-[#1D1D1F] text-white text-[11px] font-bold flex items-center justify-center shrink-0">
                          3
                        </span>
                        <span className="text-[13.5px] font-medium text-tiyin-ink">
                          Укажите Instagram, WhatsApp или телефон
                        </span>
                      </span>
                      <ChevronRight className="w-4 h-4 text-[#C7C7CC] shrink-0" />
                    </button>
                  )}
                </div>
              </div>
            )}

            {/* RECENT ORDERS (APPLE CLASSIC) */}
            <div className="ui-panel overflow-hidden shadow-[0_1px_2px_rgba(0,0,0,0.03)]">
              <div className="px-5 py-4 border-b border-[#E5E5EA]/70 flex items-center justify-between">
                <h2 className="font-semibold text-[16px] text-tiyin-ink tracking-[-0.015em]">
                  Последние заказы
                </h2>
                <button
                  type="button"
                  onClick={() => openOrders()}
                  className="text-[13px] font-medium text-[#0071E3] hover:underline"
                >
                  Все ({orders.length})
                </button>
              </div>

              {orders.length === 0 ? (
                <div className="p-7 text-center space-y-3.5">
                  <p className="text-[13.5px] text-tiyin-muted max-w-xs mx-auto">
                    Заказов пока нет — поделитесь ссылкой или QR-кодом витрины с клиентами.
                  </p>
                  <button
                    type="button"
                    onClick={() => openSettings("share")}
                    className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-[#1D1D1F] hover:bg-[#2C2C2E] text-white text-xs font-semibold tiyin-press"
                  >
                    <QrCode className="w-4 h-4" />
                    Открыть ссылку и QR
                  </button>
                </div>
              ) : (
                <div className="divide-y divide-[#F1F3F6]">
                  {orders.slice(0, 5).map((ord) => {
                    const src = SOURCE_LABELS[ord.source || "web"] || SOURCE_LABELS.web;
                    const st = ORDER_STATUS_STYLE[ord.status] || ORDER_STATUS_STYLE.new;
                    return (
                      <div
                        key={ord.id}
                        className="px-5 py-3.5 flex items-center justify-between gap-3"
                      >
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-bold text-sm text-tiyin-ink">
                              {ord.order_code}
                            </span>
                            <span
                              className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${src.className}`}
                            >
                              {src.label}
                            </span>
                            <span
                              className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${st.className}`}
                            >
                              {st.label}
                            </span>
                          </div>
                          <div className="text-xs text-tiyin-muted truncate mt-0.5">
                            {ord.client_name} • {ord.client_phone}
                          </div>
                        </div>

                        <div className="text-right shrink-0">
                          <div className="font-extrabold text-sm text-tiyin-ink tiyin-price">
                            {formatKZT(ord.total_price)}
                          </div>
                          <div className="text-[11px] text-tiyin-muted">
                            {formatDate(ord.created_at)}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}

        {/* TAB 2: ORDERS + CLIENTS + TELEGRAM RECIPIENTS */}
        {activeTab === "orders" && (
          <div className="space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h1 className="text-[24px] font-bold tracking-[-0.025em] text-tiyin-ink">
                  {ordersSubTab === "orders" ? "Заказы" : "База клиентов"}
                </h1>
                <p className="text-xs sm:text-sm text-tiyin-muted mt-0.5">
                  {ordersSubTab === "orders"
                    ? "Заявки и оплата"
                    : "История заказов и записей"}
                </p>
              </div>

              {/* Classic Apple iOS Segmented Control */}
              <div className="ui-segments relative grid grid-cols-2 self-stretch">
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute top-1 bottom-1 left-1 w-[calc(50%-4px)] rounded-[9px] bg-white shadow-sm transition-transform duration-300 ease-spring"
                  style={{
                    transform:
                      ordersSubTab === "orders" ? "translateX(0%)" : "translateX(100%)",
                  }}
                />
                <button
                  type="button"
                  onClick={() => setOrdersSubTab("orders")}
                  className={`relative z-10 px-3.5 py-1.5 rounded-[9px] text-xs font-semibold transition-colors inline-flex items-center justify-center gap-1.5 ${
                    ordersSubTab === "orders"
                      ? "text-tiyin-ink"
                      : "text-tiyin-muted hover:text-tiyin-ink"
                  }`}
                >
                  <ShoppingBag className="w-3.5 h-3.5" />
                  <span>Заказы ({orders.length})</span>
                </button>
                <button
                  type="button"
                  onClick={() => setOrdersSubTab("clients")}
                  className={`relative z-10 px-3.5 py-1.5 rounded-[9px] text-xs font-semibold transition-colors inline-flex items-center justify-center gap-1.5 ${
                    ordersSubTab === "clients"
                      ? "text-tiyin-ink"
                      : "text-tiyin-muted hover:text-tiyin-ink"
                  }`}
                >
                  <Users className="w-3.5 h-3.5" />
                  <span>Клиенты ({clients.length})</span>
                </button>
              </div>
            </div>

            {ordersSubTab === "orders" && dataErrors.orders && <p role="alert">Не удалось загрузить заказы.</p>}
            {ordersSubTab === "orders" && orderFocus && <div className="tb-card tb-row">
              <strong className="tb-grow">{orderFocus === "new" ? "Новые заказы" : orderFocus === "paid" ? "История оплат" : "Чеки на проверку"}</strong>
              <button type="button" className="tb-muted" onClick={() => openOrders()}>Сбросить</button>
            </div>}
            {ordersSubTab === "orders" ? (() => {
              const visibleOrdersList = showOrdersArchive
                ? filteredOrders.slice(10)
                : filteredOrders.slice(0, 10);
              const archivedOrdersCount = Math.max(0, filteredOrders.length - 10);

              return (
              <>
                <div className="ui-filter-row">
                  <div className="flex gap-1.5 overflow-x-auto no-scrollbar">
                    {[
                      { id: "all", label: "Все" },
                      { id: "invoice", label: "Счета" },
                      { id: "web", label: "Витрина" },
                      { id: "whatsapp", label: "WhatsApp" },
                      { id: "instagram", label: "Instagram" },
                      { id: "telegram", label: "Telegram" },
                    ].map((f) => (
                      <button
                        key={f.id}
                        type="button"
                        aria-pressed={orderSourceFilter === f.id}
                        onClick={() => {
                          setOrderSourceFilter(f.id);
                          setShowOrdersArchive(false);
                        }}
                        className={`px-3.5 py-1.5 rounded-full text-xs font-semibold tiyin-press ${
                          orderSourceFilter === f.id
                            ? "bg-[#1D1D1F] text-white"
                            : "bg-white border border-[#E5E5EA] text-tiyin-ink hover:bg-tiyin-bg"
                        }`}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>

                  <button
                    type="button"
                    onClick={() => setShowOrdersArchive((prev) => !prev)}
                    className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-semibold border transition tiyin-press ${
                      showOrdersArchive
                        ? "bg-tiyin-blue text-white border-[#0071E3]"
                        : "bg-white text-tiyin-ink border-[#E5E5EA] hover:bg-tiyin-bg"
                    }`}
                  >
                    <Archive className="w-3.5 h-3.5" />
                    <span>
                      {showOrdersArchive
                        ? "Последние 10"
                        : `Архив (${archivedOrdersCount})`}
                    </span>
                  </button>
                </div>

                {showOrdersArchive && (
                  <div className="px-4 py-2.5 rounded-[14px] bg-white border border-[#E5E5EA] flex items-center justify-between gap-2 text-xs">
                    <span className="text-tiyin-muted">
                      Архив заказов (все заказы и счета старше последних 10)
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowOrdersArchive(false)}
                      className="font-semibold text-[#0071E3] hover:underline shrink-0"
                    >
                      ← К последним 10
                    </button>
                  </div>
                )}

                {visibleOrdersList.length === 0 ? (
                  <div className="ui-panel p-8  text-center text-sm text-tiyin-muted font-medium shadow-tiyin-card">
                    {showOrdersArchive
                      ? "В архиве пока пусто — сюда попадают заказы после первых 10."
                      : "Заказов в этом разделе пока нет."}
                  </div>
                ) : (
                  <div className="space-y-3">
                    {visibleOrdersList.map((ord) => {
                      const src = SOURCE_LABELS[ord.source || "web"] || SOURCE_LABELS.web;
                      const isKaspi =
                        ord.payment_provider === "kaspi" ||
                        (ord.payment_method || "").toLowerCase().includes("kaspi");
                      const payStatus = ord.payment_status || "unpaid";

                      return (
                        <div
                          key={ord.id}
                          className="tb-panel ui-order space-y-3"
                        >
                          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                            <div className="space-y-1.5">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="font-bold text-neutral-950">
                                  {ord.order_code}
                                </span>
                                <span
                                  className={`px-2 py-0.5 rounded-md text-[11px] font-semibold ${src.className}`}
                                >
                                  {src.label}
                                </span>
                                {payStatus === "paid" && (
                                  <span className="px-2 py-0.5 rounded-md text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200/70">
                                    Оплачено
                                    {ord.payment_provider === "halyk"
                                      ? " · Halyk ePay"
                                      : ord.payment_provider === "freedom"
                                      ? " · Freedom Pay"
                                      : ""}
                                  </span>
                                )}
                                {payStatus === "pending_review" && (
                                  <span className="px-2 py-0.5 rounded-md text-[11px] font-semibold bg-amber-50 text-amber-800 border border-amber-200/70">
                                    Чек Kaspi на проверке
                                  </span>
                                )}
                                {payStatus === "unpaid" && isKaspi && (
                                  <span className="px-2 py-0.5 rounded-md text-[11px] font-semibold bg-slate-100 text-slate-600">
                                    Ожидает чек Kaspi
                                  </span>
                                )}
                                {payStatus === "unpaid" &&
                                  (ord.payment_provider === "halyk" ||
                                    ord.payment_provider === "freedom") && (
                                    <span className="px-2 py-0.5 rounded-md text-[11px] font-semibold bg-amber-50 text-amber-700">
                                      Ожидает онлайн-оплату
                                    </span>
                                  )}
                                {payStatus === "failed" && (
                                  <span className="px-2 py-0.5 rounded-md text-[11px] font-semibold bg-red-50 text-red-700">
                                    Оплата не прошла
                                  </span>
                                )}
                                <span className="text-xs text-slate-400">
                                  {formatDate(ord.created_at)}
                                </span>
                              </div>

                              <div className="text-sm font-semibold text-neutral-800">
                                {ord.client_name} • {ord.client_phone}
                              </div>
                              <div className="flex flex-wrap gap-2 text-xs text-slate-500">
                                <span>Оплата: {ord.payment_method || "Уточнить"}</span>
                                {ord.delivery_method && (
                                  <span>
                                    • Получение: {ord.delivery_method}
                                    {ord.delivery_fee && ord.delivery_fee > 0
                                      ? ` (+${formatKZT(ord.delivery_fee)})`
                                      : ""}
                                  </span>
                                )}
                              </div>
                              {ord.delivery_address && (
                                <div className="text-xs font-semibold text-tiyin-ink">
                                  Адрес доставки: {ord.delivery_address}
                                </div>
                              )}
                              {ord.comment && (
                                <div className="text-xs text-slate-500">
                                  Комментарий: {ord.comment}
                                </div>
                              )}
                              <div className="tb-order-tools">{accessToken && <OrderRecoveryControls orderId={ord.id} accessToken={accessToken} />}</div>
                              {ord.source === "invoice" && (
                                <div className="flex flex-wrap items-center gap-1.5 pt-1">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      navigator.clipboard.writeText(`${origin}/pay/${ord.order_code}`);
                                      setCopiedInvoiceCode(ord.order_code);
                                      setTimeout(() => setCopiedInvoiceCode(null), 2000);
                                    }}
                                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-[9px] bg-tiyin-bg hover:bg-[#EBEBF0] border border-[#E5E5EA] text-[11px] font-semibold text-tiyin-ink"
                                  >
                                    {copiedInvoiceCode === ord.order_code ? (
                                      <>
                                        <Check className="w-3 h-3 text-[#34C759]" />
                                        <span className="text-[#248A3D]">Ссылка скопирована</span>
                                      </>
                                    ) : (
                                      <>
                                        <Copy className="w-3 h-3 text-tiyin-muted" />
                                        <span>Ссылка на счёт</span>
                                      </>
                                    )}
                                  </button>
                                  {payStatus !== "paid" && (
                                    <button
                                      type="button"
                                      onClick={() => handleDeleteInvoiceByCode(ord.id, ord.order_code)}
                                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-[9px] text-[11px] font-medium text-tiyin-muted hover:text-[#FF3B30] hover:bg-[#FF3B30]/[0.08] transition"
                                    >
                                      <Trash2 className="w-3 h-3" />
                                      <span>Удалить счёт</span>
                                    </button>
                                  )}
                                </div>
                              )}
                              <div className="text-sm text-slate-700 pt-1">
                                {Array.isArray(ord.items)
                                  ? ord.items
                                      .map((i) => `${i.name} ×${i.quantity}`)
                                      .join(", ")
                                  : ""}
                              </div>
                              {(Number((ord as unknown as { bonus_spent?: number }).bonus_spent || 0) > 0 ||
                                Number((ord as unknown as { bonus_earned?: number }).bonus_earned || 0) > 0) && (
                                <div className="flex flex-wrap items-center gap-1.5 pt-1">
                                  {Number((ord as unknown as { bonus_spent?: number }).bonus_spent || 0) > 0 && (
                                    <span className="px-2 py-0.5 rounded-md text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200/70">
                                      🎁 Списано бонусами: −{formatKZT(Number((ord as unknown as { bonus_spent?: number }).bonus_spent || 0))}
                                    </span>
                                  )}
                                  {Number((ord as unknown as { bonus_earned?: number }).bonus_earned || 0) > 0 && (
                                    <span className="px-2 py-0.5 rounded-md text-[11px] font-semibold bg-indigo-50 text-indigo-700 border border-indigo-200/70">
                                      ✨ Кэшбэк: +{formatKZT(Number((ord as unknown as { bonus_earned?: number }).bonus_earned || 0))}
                                    </span>
                                  )}
                                </div>
                              )}
                            </div>

                            <div className="flex sm:flex-col items-center sm:items-end justify-between gap-2 pt-2 sm:pt-0 border-t sm:border-t-0 border-slate-100 shrink-0">
                              <div className="text-lg font-extrabold text-neutral-950">
                                {formatKZT(ord.total_price)}
                              </div>
                              <select
                                value={ord.status}
                                onChange={(e) =>
                                  updateOrderStatus(ord.id, e.target.value as OrderStatus)
                                }
                                className="px-3 py-1.5 rounded-xl border border-slate-300 text-xs font-semibold bg-white"
                              >
                                <option value="new">Новый</option>
                                <option value="in_progress">В работе</option>
                                <option value="done">Выполнен</option>
                                <option value="cancelled">Отменен</option>
                              </select>
                            </div>
                          </div>

                          {/* Kaspi Receipt Bar inside Order Card */}
                          {ord.receipt_url && (
                            <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2">
                              <div className="flex flex-wrap items-center gap-2">
                                <button
                                  type="button"
                                  onClick={() => setPreviewReceiptOrder(ord)}
                                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-blue-50 hover:bg-blue-100 text-blue-700 text-xs font-semibold transition"
                                >
                                  <FileText className="w-3.5 h-3.5" />
                                  <span>Посмотреть чек</span>
                                </button>
                                <a
                                  href={ord.receipt_url}
                                  target="_blank"
                                  rel="noreferrer"
                                  download
                                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-neutral-800 text-xs font-semibold transition"
                                >
                                  <Download className="w-3.5 h-3.5" />
                                  <span>Сохранить</span>
                                </a>
                              </div>

                              {payStatus !== "paid" && (
                                <button
                                  type="button"
                                  onClick={() => updateOrderPaymentStatus(ord.id, "paid")}
                                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold transition shadow-sm"
                                >
                                  <Check className="w-3.5 h-3.5" />
                                  <span>Подтвердить оплату</span>
                                </button>
                              )}
                            </div>
                          )}

                          {/* TIYIN Delivery Control (Yandex Courier on Demand) */}
                          <div className="tb-order-tools">
                            <OrderDeliveryControl
                              order={ord}
                              delivery={deliveriesByOrder[ord.id] || null}
                              accessToken={accessToken}
                              onDeliveryUpdated={(updated) =>
                                setDeliveriesByOrder((prev) => ({
                                  ...prev,
                                  [ord.id]: updated,
                                }))
                              }
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* PWA WEB PUSH & LIVE SOUND NOTIFICATIONS CARD */}
                <div className="tb-panel space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                    <div id="business-order-notifications" className="flex items-start gap-3">
                      <span className="w-10 h-10 rounded-2xl bg-[#0071E3]/[0.1] text-[#0071E3] flex items-center justify-center shrink-0">
                        <Bell className="w-5 h-5" />
                      </span>
                      <div>
                        <h2 className="font-bold text-base text-tiyin-ink">
                          Пуш-уведомления и звук на телефоне (PWA)
                        </h2>
                        <p className="text-xs text-tiyin-muted mt-0.5 leading-relaxed">
                          Получайте системные уведомления со звуком на экран блокировки, даже когда приложение или браузер закрыты.
                        </p>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={handleToggleSound}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold border shrink-0 self-start transition ${
                        soundEnabled
                          ? "bg-[#1D1D1F] text-white border-[#1D1D1F]"
                          : "bg-tiyin-bg text-tiyin-muted border-[#E5E5EA]"
                      }`}
                    >
                      {soundEnabled ? (
                        <>
                          <Volume2 className="w-3.5 h-3.5" />
                          <span>Звук в кабинете: Вкл</span>
                        </>
                      ) : (
                        <>
                          <VolumeX className="w-3.5 h-3.5" />
                          <span>Звук: Выкл</span>
                        </>
                      )}
                    </button>
                  </div>

                  {isIosBrowserNotInstalled && (
                    <div className="rounded-2xl bg-amber-50 border border-amber-200/80 p-3.5 text-xs text-amber-950 space-y-1 leading-relaxed">
                      <div className="font-bold">Как включить пуши на iPhone:</div>
                      <div>
                        1. Нажмите кнопку <strong>«Поделиться»</strong> внизу Safari → выберите <strong>«На экран «Домой»»</strong>.
                      </div>
                      <div>
                        2. Откройте иконку <strong>TIYIN OS</strong> с рабочего стола и нажмите кнопку подключения ниже.
                      </div>
                    </div>
                  )}

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={pushSubscribing}
                      onClick={handleEnableDevicePush}
                      className="inline-flex items-center gap-2 px-4 py-2.5 rounded-full bg-tiyin-blue hover:bg-[#0062C4] text-white text-xs font-semibold transition disabled:opacity-50"
                    >
                      <Smartphone className="w-4 h-4" />
                      <span>
                        {pushSubscribing
                          ? "Подключаем..."
                          : currentDeviceSubscribed
                          ? "Это устройство подключено ✓"
                          : "Включить пуши на этом устройстве"}
                      </span>
                    </button>

                    {pushSubscriptions.length > 0 && (
                      <button
                        type="button"
                        disabled={pushTesting}
                        onClick={handleTestDevicePush}
                        className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-full bg-tiyin-bg hover:bg-[#EBEBF0] border border-[#E5E5EA] text-tiyin-ink text-xs font-semibold transition disabled:opacity-50"
                      >
                        <BellRing className="w-3.5 h-3.5 text-[#0071E3]" />
                        <span>{pushTesting ? "Отправка..." : "Тестовый пуш"}</span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => {
                        playOrderChime(true);
                        setLiveAlertBanner({
                          badge: "Новый заказ",
                          title: "ORD-4812 · 12 500 ₸",
                          subtitle: "Пример уведомления в кабинете",
                          itemsPreview: "Так будет всплывать каждый новый заказ и оплата",
                          createdAtLabel: "сейчас",
                        });
                        fireSystemBannerNotification(
                          "Новый заказ ORD-4812 · 12 500 ₸",
                          "Так будет приходить уведомление о заказе на экран",
                          `preview-${Date.now()}`
                        );
                      }}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-full bg-tiyin-bg hover:bg-[#EBEBF0] border border-[#E5E5EA] text-tiyin-ink text-xs font-semibold transition"
                    >
                      <Volume2 className="w-3.5 h-3.5 text-tiyin-muted" />
                      <span>Проверить звук и баннер</span>
                    </button>
                  </div>

                  {pushNotice && (
                    <div className="text-xs text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-xl px-3.5 py-2.5">
                      {pushNotice}
                    </div>
                  )}

                  {pushError && (
                    <div className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-xl px-3.5 py-2.5">
                      {pushError}
                    </div>
                  )}

                  {pushSubscriptions.length > 0 && (
                    <div className="space-y-2 pt-1">
                      <div className="text-[11px] font-semibold uppercase tracking-wider text-tiyin-muted">
                        Подключённые устройства ({pushSubscriptions.length})
                      </div>
                      {pushSubscriptions.map((sub) => (
                        <div
                          key={sub.id}
                          className="flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-2xl bg-slate-50 border border-slate-200/80"
                        >
                          <div className="min-w-0">
                            <div className="text-xs font-semibold text-tiyin-ink truncate">
                              {sub.device_label || "Устройство"}
                            </div>
                            <div className="text-[11px] text-tiyin-muted">
                              Подключено {formatDate(sub.created_at)}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleRemovePushDevice(sub.id)}
                            title="Отключить устройство"
                            className="p-1.5 rounded-xl text-slate-400 hover:text-red-600 hover:bg-red-50 transition"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* INSTANT TELEGRAM ORDER RECIPIENTS (BOTTOM OF ORDERS TAB) */}
                <div className="tb-panel space-y-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-3">
                      <span className="w-10 h-10 rounded-2xl bg-sky-50 text-sky-600 flex items-center justify-center shrink-0">
                        <Send className="w-5 h-5" />
                      </span>
                      <div>
                        <h2 className="font-bold text-base text-neutral-950">
                          Мгновенные заказы и чеки в Telegram
                        </h2>
                        <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">
                          Добавьте себя, менеджера или продавца. Заказы и чеки Kaspi будут
                          приходить им прямо в Telegram — <strong>без доступа в ваш кабинет</strong>.
                        </p>
                      </div>
                    </div>
                  </div>

                  {/* Current recipients list */}
                  {tgRecipientsLoading ? (
                    <div className="text-xs text-slate-400">Загрузка получателей...</div>
                  ) : tgRecipients.length === 0 ? (
                    <div className="rounded-2xl bg-slate-50 border border-dashed border-slate-200 p-4 text-xs text-slate-500">
                      Получатели пока не добавлены — укажите Telegram Chat ID ниже, чтобы
                      заказы и чеки приходили мгновенно.
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {tgRecipients.map((rec) => (
                        <div
                          key={rec.id}
                          className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-2xl bg-slate-50 border border-slate-200/80"
                        >
                          <div className="min-w-0">
                            <div className="font-semibold text-sm text-neutral-950 truncate">
                              {rec.name}
                            </div>
                            <div className="text-xs text-slate-500">
                              Chat ID: <span className="font-mono">{rec.chat_id}</span>
                            </div>
                          </div>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              disabled={testingChatId === rec.chat_id}
                              onClick={() => handleTestTgRecipient(rec)}
                              className="px-3 py-1.5 rounded-xl bg-white hover:bg-slate-100 border border-slate-200 text-xs font-semibold text-neutral-800 transition disabled:opacity-50"
                            >
                              {testingChatId === rec.chat_id ? "Отправка..." : "Тест"}
                            </button>
                            <button
                              type="button"
                              disabled={tgRecipientsSaving}
                              onClick={() => handleRemoveTgRecipient(rec.id)}
                              className="p-2 rounded-xl text-slate-400 hover:text-red-600 hover:bg-red-50 transition"
                              title="Удалить получателя"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Add new recipient form */}
                  <form
                    onSubmit={handleAddTgRecipient}
                    className="grid grid-cols-1 sm:grid-cols-[1fr_1fr_auto] gap-2.5 pt-1"
                  >
                    <input
                      type="text"
                      placeholder="Имя / роль (напр. Менеджер Айгуль)"
                      value={newRecName}
                      onChange={(e) => setNewRecName(e.target.value)}
                      className="px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-neutral-900"
                    />
                    <input
                      type="text"
                      placeholder="Telegram Chat ID (напр. 123456789)"
                      value={newRecChatId}
                      onChange={(e) => setNewRecChatId(e.target.value)}
                      className="px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-neutral-900"
                      required
                    />
                    <button
                      type="submit"
                      disabled={tgRecipientsSaving}
                      className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl ui-primary disabled:opacity-50  text-xs sm:text-sm font-semibold transition"
                    >
                      <UserPlus className="w-4 h-4" />
                      <span>Добавить</span>
                    </button>
                  </form>

                  {tgRecMessage && (
                    <div className="text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-xl px-3.5 py-2.5">
                      {tgRecMessage}
                    </div>
                  )}
                  {tgRecError && (
                    <div className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-xl px-3.5 py-2.5">
                      {tgRecError}
                    </div>
                  )}

                  <div className="rounded-2xl bg-sky-50/70 border border-sky-200/70 p-3.5 text-[11px] text-sky-950 space-y-1 leading-relaxed">
                    <div className="font-bold text-sky-900">
                      Как подключить менеджера или продавца за 30 секунд:
                    </div>
                    <div>
                      1. Пусть сотрудник откроет в Telegram бота{" "}
                      <a
                        href="https://t.me/tiyinapp_bot"
                        target="_blank"
                        rel="noreferrer"
                        className="font-semibold underline"
                      >
                        @tiyinapp_bot
                      </a>{" "}
                      и нажмёт <strong>Start</strong> (иначе Telegram не даст боту написать первым).
                    </div>
                    <div>
                      2. Пусть откроет{" "}
                      <a
                        href="https://t.me/userinfobot"
                        target="_blank"
                        rel="noreferrer"
                        className="font-semibold underline"
                      >
                        @userinfobot
                      </a>
                      , скопирует свой цифровой <strong>Id</strong> и отправит вам.
                    </div>
                    <div>
                      3. Вставьте его ID в поле выше, нажмите <strong>Добавить</strong> и проверьте
                      кнопкой <strong>Тест</strong>.
                    </div>
                  </div>
                </div>
              </>
              );
            })() : (
              /* SUB-TAB: CLIENTS DATABASE + BONUS BALANCES */
              <div className="tb-stack">
                {dataErrors.clients ? <p role="alert">Не удалось загрузить клиентов.</p> : <>
                <Summary kind="crm" title={`Клиентов · ${clients.length}`}>
                  С повторными заказами · {clients.filter(c=>c.orders_count>1).length}
                </Summary>
              <div className="tb-table-panel crm-list">
                <table className="tb-table w-full text-left text-sm">
                  <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-500">
                    <tr>
                      <th className="px-5 py-3">Клиент</th>
                      <th className="px-5 py-3">Телефон</th>
                      <th className="px-5 py-3">Заказов / Выручка</th>
                      <th className="px-5 py-3">Бонусы (1 б. = 1 ₸)</th>
                      <th className="px-5 py-3 text-right">Управление</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {clients.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="px-5 py-8 text-center text-slate-500">
                          База клиентов пока пуста.
                        </td>
                      </tr>
                    ) : (
                      clients.map((c) => {
                        const bonusBal = Number(
                          (c as unknown as { bonus_balance?: number }).bonus_balance || 0
                        );
                        return (
                          <tr key={c.id}>
                            <td className="px-5 py-3.5">
                              <div className="font-medium text-neutral-950">{c.name}</div>
                              <div className="text-[11px] text-slate-400">
                                {formatDate(c.last_order_at)}
                              </div>
                            </td>
                            <td className="px-5 py-3.5 text-slate-600">{c.phone}</td>
                            <td className="px-5 py-3.5">
                              <div className="font-semibold text-neutral-950">
                                {formatKZT(c.total_spent)}
                              </div>
                              <div className="text-[11px] text-slate-500">
                                Заказов: {c.orders_count}
                              </div>
                            </td>
                            <td className="px-5 py-3.5">
                              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200/80 text-xs font-bold">
                                <Gift className="w-3.5 h-3.5" />
                                {formatKZT(bonusBal)}
                              </span>
                            </td>
                            <td className="px-5 py-3.5 text-right">
                              <button
                                type="button"
                                onClick={() =>
                                  openClientBonusModal(
                                    c as ClientRecord & { bonus_balance?: number }
                                  )
                                }
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-xs font-semibold text-neutral-900 transition"
                              >
                                <Gift className="w-3.5 h-3.5 text-[#0071E3]" />
                                <span>История и ± бонусы</span>
                              </button>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
                </>}
              </div>
            )}
          </div>
        )}

        {activeTab === "connect" && !preview && accessToken && (
          <ConnectWorkspace key={business.id} live={{mode:"business",businessId:business.id,accessToken,onAI:()=>openSettings("ai"),onNotifications:()=>openSettings("account")}} />
        )}
        {activeTab === "connect" && preview && <div data-testid="demo-connect"><ConnectWorkspace embedded /></div>}

        {activeTab === "catalog" && <>
          <div className="tb-stack mb-3 ui-screen">
            <h1>{catalogPanel === "editor" ? "Витрина" : "Ссылки и QR"}</h1>
            {catalogPanel === "editor" && <Summary kind="catalog" title={business.name}>
              {dataErrors.products ? "Каталог недоступен" : `Доступно позиций · ${products.filter(p=>p.is_available).length}`}
            </Summary>}
          </div>
          <div className="tb-card tb-menu mb-4">
            {catalogPanel === "editor" && <MenuRow icon={<Package/>} title="Каталог" description="Товары и услуги"
              onClick={() => {if (trail.at(-1)?.activeTab === "products") goBack(); else {remember();setActiveTab("products");}}}/>}
            <MenuRow icon={<QrCode />} title={catalogPanel === "editor" ? "Ссылки и QR" : "Вернуться к редактору витрины"}
              onClick={() => { if (trail.at(-1)?.activeTab === "catalog") goBack(); else { remember(); setCatalogPanel(catalogPanel === "editor" ? "links" : "editor"); } }} />
          </div>
          {catalogPanel === "editor" && <div className="tb-native-editor">
            {preview ? <p className="tb-muted">В рабочем кабинете здесь открывается существующий редактор витрины.</p> : (
              <VisualStorefrontEditor business={business} products={products}
                onProductsChange={setProducts} onNotice={showNotice} onError={setUploadError}
                initialEditId={editProductId} initialOpenAddProduct={addProductOpen}
                onConsumedInitialAdd={() => {setAddProductOpen(false);setEditProductId(undefined);}} />
            )}
          </div>}
        </>}

        {/* TAB 5: SETTINGS */}
        {activeTab === "settings" && (
          <div key={settingsSection} className="space-y-4">
            {settingsSection === "menu" && (
              <>
                <div>
                  <h1 className="text-2xl font-bold text-neutral-950">
                    Профиль и настройки
                  </h1>
                  <p className="text-xs sm:text-sm text-slate-500">
                    {business.name} • {business.city}
                  </p>
                </div>

                <div className="tb-card tb-menu">
                  {!preview && accessToken && <CatalogSettings key={business.id} token={accessToken} shop={business.id} />}
                  <MenuRow icon={<Building2 />} title="Бизнес" description="Профиль, реквизиты и бренд" onClick={() => openSettings("company")} />
                  <MenuRow icon={<CreditCard />} title="Оплата" description="Платёжные системы и счета" onClick={() => openSettings("payments")} />
                  <MenuRow icon={<Truck />} title="Доставка" description="Свои курьеры, Яндекс и тарифы" onClick={() => openSettings("delivery")} />
                  <MenuRow icon={<Gift />} title="Лояльность" description="Кешбэк и бонусы клиентов" onClick={() => openSettings("cashback")} />
                  <MenuRow icon={<Phone />} title="Контакты" description="Телефон и социальные сети" onClick={() => openSettings("contacts")} />
                  <MenuRow icon={<Bell />} title="Коммуникации" description="TIYIN Connect, рассылки и TIYIN AI" onClick={() => openSettings("communications")} />
                  <MenuRow icon={<ShieldCheck />} title="Уведомления и безопасность" description="Вход, устройства и документы" onClick={() => openSettings("account")} />
                  <MenuRow icon={<Receipt />} title="Тариф" description={getProPlanLabel(business.plan_tier)} onClick={() => openSettings("billing")} />
                </div>

              </>
            )}

            {settingsSection === "communications" && <section className="tb-card tb-menu">
              <h1 className="tb-title">Коммуникации</h1>
              <MenuRow icon={<Bell />} title="TIYIN Connect" description="Диалоги, рассылки, аудитория и быстрые ответы" onClick={() => handleSelectMainTab("connect")} />
              <MenuRow icon={<Sparkles />} title="TIYIN AI" description="Текущие диалоги, уведомления и подписка" onClick={() => openSettings("ai")} />
              <MenuRow icon={<Settings />} title="Уведомления" onClick={() => openSettings("account")} />
              <p className="tb-muted">WhatsApp Business и Instagram Direct · планируются</p>
            </section>}
            {settingsSection === "ai" && <TiyinAiCenter accessToken={accessToken} business={business} orders={orders} preview={Boolean(preview)} />}

            {settingsSection === "billing" && <>
              <h1 className="tb-title">Тариф</h1>
                {/* Billing & Subscription Status Card */}
                <div className="tb-panel space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                        Ваш тариф
                      </div>
                      <div className="font-bold text-base text-neutral-950 mt-0.5">
                        {getProPlanLabel(business.plan_tier)}
                      </div>
                    </div>
                    <span
                      className={`px-3 py-1 rounded-full text-xs font-semibold ${
                        billingInfo.status === "overdue"
                          ? "bg-red-50 text-red-700"
                          : billingInfo.status === "grace" ||
                            billingInfo.status === "expiring_soon"
                          ? "bg-amber-50 text-amber-800"
                          : "bg-emerald-50 text-emerald-700"
                      }`}
                    >
                      {billingInfo.label}
                    </span>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 text-xs">
                    <div className="rounded-2xl bg-slate-50 p-3">
                      <div className="text-slate-400">Пользуетесь</div>
                      <div className="font-bold text-neutral-950 mt-0.5">
                        {billingInfo.daysUsed} дн.
                      </div>
                    </div>
                    <div className="rounded-2xl bg-slate-50 p-3">
                      <div className="text-slate-400">
                        {billingInfo.isPaid ? "Оплачено до" : "Бесплатно до"}
                      </div>
                      <div className="font-bold text-neutral-950 mt-0.5">
                        {formattedActiveUntil}
                      </div>
                    </div>
                    <div className="rounded-2xl bg-slate-50 p-3 col-span-2 sm:col-span-1">
                      <div className="text-slate-400">Осталось</div>
                      <div className="font-bold text-neutral-950 mt-0.5">
                        {billingInfo.daysLeft >= 0
                          ? `${billingInfo.daysLeft} дн.`
                          : `Просрочено ${Math.abs(billingInfo.daysLeft)} дн.`}
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs text-slate-500">
                    <span>
                      Базовый: <strong>{formatKZT(SAAS_BASE_MONTHLY_PRICE)}/мес</strong> (3 мес. бесплатно) · PRO: <strong>{formatKZT(SAAS_PRO_MONTHLY_PRICE)}/мес</strong> (1 мес. бесплатно)
                    </span>
                    <button
                      type="button"
                      onClick={() => openSettings("ai")}
                      className="font-semibold text-blue-600 hover:underline"
                    >
                      Подключить TIYIN AI →
                    </button>
                  </div>
                </div>

                {canActivateFreeProTrial(business) && (
                  <div className="tb-hero tb-hero-inline">
                    <div className="space-y-1.5">
                      <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-white/12 text-white text-[11px] font-semibold">
                        Бизнес PRO · 1 месяц бесплатно
                      </div>
                      <div className="text-xs text-white/75 leading-relaxed">
                        Откройте авто-оплату через API банков (Halyk ePay / Freedom Pay) и вызов курьеров через ваш API Яндекс Доставки. Далее {formatKZT(SAAS_PRO_MONTHLY_PRICE)}/мес.
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={activatingPro}
                      onClick={handleActivateProTrial}
                      className="px-5 py-2.5 rounded-full bg-tiyin-blue hover:bg-[#0062C4] text-white text-xs font-semibold shrink-0 tiyin-press disabled:opacity-50"
                    >
                      {activatingPro ? "Включаем..." : "Включить PRO бесплатно"}
                    </button>
                  </div>
                )}

            </>}
            {settingsSection === "account" && <>
              <h1 className="tb-title">Уведомления и безопасность</h1>
              <Card><MenuRow icon={<Bell />} title="Получатели и устройства" description="Telegram, push и звук" onClick={() => {
                openOrders();
                requestAnimationFrame(() => requestAnimationFrame(() => document.getElementById("business-order-notifications")?.scrollIntoView()));
              }} /></Card>
                {/* Unified Auth & Notifications Card (Google/Email + Telegram) */}
                <div className="tb-panel space-y-4">
                  <div>
                    <div className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                      Способы входа и уведомления
                    </div>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Один аккаунт для сайта (Google / почта) и Telegram Mini App. Привязанный Telegram автоматически получает все заказы и чеки.
                    </p>
                  </div>

                  {/* 1. Telegram block */}
                  <div className="rounded-2xl bg-slate-50 border border-slate-200/80 p-4 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span className="w-9 h-9 rounded-xl bg-sky-100 text-sky-600 flex items-center justify-center shrink-0">
                          <Send className="w-4 h-4" />
                        </span>
                        <div className="min-w-0">
                          <div className="font-semibold text-sm text-neutral-950">
                            Telegram (вход + уведомления)
                          </div>
                          <div className="text-xs text-slate-500 truncate mt-0.5">
                            {linkedTelegramId
                              ? `${
                                  linkedTelegramUsername
                                    ? `@${linkedTelegramUsername}`
                                    : `ID ${linkedTelegramId}`
                                } · вход в 1 клик и уведомления активны`
                              : "Привяжите Telegram для входа в 1 клик и получения заказов"}
                          </div>
                        </div>
                      </div>
                      {linkedTelegramId && (
                        <span className="px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700 text-xs font-semibold shrink-0">
                          Подключён
                        </span>
                      )}
                    </div>

                    {!linkedTelegramId && (
                      <div className="space-y-2.5 pt-1">
                        <TelegramAuthButton
                          action="link"
                          accessToken={accessToken}
                          label="Привязать Telegram к кабинету"
                          onSuccess={async (res) => {
                            if (res.telegram_id) {
                              setLinkedTelegramId(res.telegram_id);
                              setLinkedTelegramUsername(res.telegram_username || "");
                              setTgLinkCode("");
                              setTgDeepLink("");
                              showNotice(
                                "Telegram привязан! Вход в 1 клик и уведомления о заказах включены автоматически."
                              );
                              try {
                                const recRes = await fetch("/api/dashboard/order-recipients", {
                                  headers: { Authorization: `Bearer ${accessToken}` },
                                });
                                if (recRes.ok) {
                                  const recJson = await recRes.json();
                                  if (Array.isArray(recJson.recipients)) {
                                    setTgRecipients(recJson.recipients);
                                  }
                                }
                              } catch {
                                // ignore
                              }
                            }
                          }}
                          onError={(msg) => setUploadError(msg)}
                        />

                        {!tgLinkCode ? (
                          <button
                            type="button"
                            disabled={generatingTgCode}
                            onClick={handleGenerateTelegramLinkCode}
                            className="w-full py-2.5 px-3.5 rounded-xl bg-white hover:bg-slate-100 border border-slate-200 text-xs font-semibold text-neutral-800 inline-flex items-center justify-center gap-1.5 transition"
                          >
                            <KeyRound className="w-3.5 h-3.5" />
                            <span>
                              {generatingTgCode
                                ? "Генерируем код..."
                                : "Код / ссылка для Telegram Mini App"}
                            </span>
                          </button>
                        ) : (
                          <div className="rounded-xl bg-white border border-sky-200 p-3.5 space-y-2.5">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-xs text-slate-600">
                                6-значный код (действует 15 мин):
                              </span>
                              <span className="font-mono text-base font-extrabold tracking-widest text-neutral-950 bg-slate-100 px-2.5 py-1 rounded-lg">
                                {tgLinkCode}
                              </span>
                            </div>
                            {tgDeepLink && (
                              <a
                                href={tgDeepLink}
                                target="_blank"
                                rel="noreferrer"
                                className="w-full py-2.5 px-3.5 rounded-xl bg-[#229ED9] hover:bg-[#1c8cc2] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition"
                              >
                                <Send className="w-3.5 h-3.5" />
                                <span>Открыть Telegram и привязать в 1 клик</span>
                              </a>
                            )}
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  {/* 2. Google / Email block */}
                  <div className="rounded-2xl bg-slate-50 border border-slate-200/80 p-4 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span className="w-9 h-9 rounded-xl bg-neutral-200/80 text-neutral-900 flex items-center justify-center shrink-0">
                          <Mail className="w-4 h-4" />
                        </span>
                        <div className="min-w-0">
                          <div className="font-semibold text-sm text-neutral-950">
                            Google / Электронная почта
                          </div>
                          <div className="text-xs text-slate-500 truncate mt-0.5">
                            {!isSyntheticEmail
                              ? userEmail
                              : "Укажите ваш Gmail и пароль — сможете входить через Google или почту с любого браузера"}
                          </div>
                        </div>
                      </div>
                      {!isSyntheticEmail && (
                        <span className="px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700 text-xs font-semibold shrink-0">
                          Подключена
                        </span>
                      )}
                    </div>

                    {isSyntheticEmail && (
                      <form onSubmit={handleLinkEmail} className="space-y-2.5 pt-1">
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                          <input
                            type="email"
                            value={linkEmailInput}
                            onChange={(e) => setLinkEmailInput(e.target.value)}
                            placeholder="Ваш Gmail (name@gmail.com)"
                            className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white text-sm focus:outline-none focus:ring-2 focus:ring-neutral-900"
                            required
                          />
                          <input
                            type="password"
                            value={linkPasswordInput}
                            onChange={(e) => setLinkPasswordInput(e.target.value)}
                            placeholder="Пароль (от 6 символов)"
                            minLength={6}
                            className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white text-sm focus:outline-none focus:ring-2 focus:ring-neutral-900"
                            required
                          />
                        </div>

                        {linkEmailError && (
                          <div className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-xl px-3 py-2">
                            {linkEmailError}
                          </div>
                        )}

                        <button
                          type="submit"
                          disabled={linkingEmail}
                          className="w-full sm:w-auto px-4 py-2.5 rounded-xl ui-primary disabled:opacity-50  text-xs font-semibold transition"
                        >
                          {linkingEmail ? "Сохраняем..." : "Привязать почту"}
                        </button>
                      </form>
                    )}
                  </div>
                </div>

                <div className="ui-panel px-5 py-4 shadow-sm flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
                  <span className="font-semibold text-neutral-800">Правовые документы (РУС / ҚАЗ)</span>
                  <div className="flex flex-wrap items-center gap-3">
                    <Link href="/offer" target="_blank" className="hover:text-neutral-950 underline">
                      Оферта
                    </Link>
                    <Link href="/terms" target="_blank" className="hover:text-neutral-950 underline">
                      Соглашение
                    </Link>
                    <Link href="/privacy" target="_blank" className="hover:text-neutral-950 underline">
                      Конфиденциальность
                    </Link>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={handleLogout}
                  className="w-full py-3.5 rounded-2xl bg-white border border-slate-200 text-red-600 hover:bg-red-50 text-sm font-semibold inline-flex items-center justify-center gap-2 shadow-sm transition"
                >
                  <LogOut className="w-4 h-4" />
                  Выйти из кабинета
                </button>
            </>}

            {/* SUB-SECTION: COMPANY & COVER IMAGE */}
            {settingsSection === "company" && (
              <form onSubmit={handleSaveBusiness} className="space-y-4 max-w-2xl">
                <h1 className="text-2xl font-bold text-neutral-950">
                  О компании и бренд
                </h1>

                {/* Storefront Template Selector Card */}
                <div className="tb-panel space-y-3">
                  <div>
                    <div className="font-semibold text-sm text-neutral-950">
                      Формат витрины
                    </div>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Выберите внешний вид витрины под ваш тип бизнеса. Переключается мгновенно.
                    </p>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      onClick={() => handleSelectStorefrontTemplate("shop")}
                      className={`text-left p-3.5 rounded-2xl border-2 transition ${
                        (business.storefront_template || "shop") === "shop"
                          ? "border-neutral-950 bg-neutral-50"
                          : "border-slate-200 hover:border-slate-300 bg-white"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-sm text-neutral-950">
                          Магазин / Еда
                        </span>
                        {(business.storefront_template || "shop") === "shop" && (
                          <span className="px-2 py-0.5 rounded-full bg-neutral-950 text-white text-[10px] font-semibold">
                            Активен
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-slate-500 mt-1 leading-relaxed">
                        Сетка карточек с фото, корзина, самовывоз и доставка.
                      </p>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleSelectStorefrontTemplate("services")}
                      className={`text-left p-3.5 rounded-2xl border-2 transition ${
                        business.storefront_template === "services"
                          ? "border-neutral-950 bg-neutral-50"
                          : "border-slate-200 hover:border-slate-300 bg-white"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-sm text-neutral-950">
                          Услуги и запись
                        </span>
                        {business.storefront_template === "services" && (
                          <span className="px-2 py-0.5 rounded-full bg-neutral-950 text-white text-[10px] font-semibold">
                            Активен
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-slate-500 mt-1 leading-relaxed">
                        Чистый прайс-лист с длительностью и быстрой записью на дату и время.
                      </p>
                    </button>
                  </div>
                </div>

                {/* Logo Upload Card (PWA App Icon & Short Name) */}
                <div className="tb-panel space-y-4">
                  <div className="flex items-start justify-between gap-4">
                    <div>
                      <div className="font-semibold text-sm text-neutral-950">
                        Иконка и имя приложения (PWA)
                      </div>
                      <p className="text-xs text-slate-500 mt-1">
                        Загрузите квадратный логотип (PNG или JPG, лучше 512×512 px) и укажите
                        короткое название — именно так ваше приложение будет выглядеть на главном
                        экране телефона клиента.
                      </p>
                    </div>

                    {/* Live App Icon Preview */}
                    <div className="flex flex-col items-center gap-1.5 shrink-0">
                      <div className="w-16 h-16 rounded-[18px] border border-slate-200 bg-neutral-950 overflow-hidden flex items-center justify-center shadow-sm">
                        {business.logo_url ? (
                          <img
                            src={business.logo_url}
                            alt="Логотип бизнеса"
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <span className="text-white font-extrabold text-lg tracking-tight">
                            {(business.pwa_short_name || business.name || "TS")
                              .trim()
                              .slice(0, 2)
                              .toUpperCase()}
                          </span>
                        )}
                      </div>
                      <span className="text-[11px] font-medium text-neutral-800 max-w-[76px] truncate text-center leading-tight">
                        {(business.pwa_short_name || "").trim() ||
                          business.name.slice(0, 12)}
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2.5">
                    <label className="inline-flex items-center gap-2 px-4 py-2 rounded-xl ui-primary  text-xs font-semibold cursor-pointer transition">
                      <Upload className="w-3.5 h-3.5" />
                      <span>
                        {uploadingLogo
                          ? "Загружаем..."
                          : business.logo_url
                          ? "Заменить логотип"
                          : "Загрузить логотип"}
                      </span>
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        onChange={handleUploadLogo}
                        disabled={uploadingLogo}
                        className="hidden"
                      />
                    </label>

                    {business.logo_url && (
                      <button
                        type="button"
                        onClick={handleRemoveLogo}
                        className="px-3.5 py-2 rounded-xl border border-slate-200 text-xs font-medium text-slate-600 hover:bg-slate-50"
                      >
                        Удалить логотип
                      </button>
                    )}
                  </div>

                  <div className="pt-2 border-t border-slate-100 space-y-1.5">
                    <div className="flex items-center justify-between">
                      <label className="block text-xs font-medium text-slate-600">
                        Короткое имя под иконкой на телефоне
                      </label>
                      <span className="text-[11px] text-slate-400">
                        {(business.pwa_short_name || "").length}/12
                      </span>
                    </div>
                    <div className="flex gap-2">
                      <input
                        type="text"
                        maxLength={12}
                        value={business.pwa_short_name || ""}
                        onChange={(e) =>
                          setBusiness({
                            ...business,
                            pwa_short_name: e.target.value.slice(0, 12),
                          })
                        }
                        placeholder="Например: MAKS"
                        className="flex-1 px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-neutral-900"
                      />
                      <button
                        type="button"
                        onClick={handleSavePwaShortName}
                        className="px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-neutral-900 text-xs font-semibold transition shrink-0"
                      >
                        Сохранить
                      </button>
                    </div>
                    <p className="text-[11px] text-slate-400">
                      До 12 символов, чтобы название не обрезалось на экране телефона (вместо «MAKS замена масла» — просто «MAKS»).
                    </p>
                  </div>
                </div>

                {/* Brand Color Picker Card */}
                <div className="tb-panel space-y-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-3">
                      <span
                        className="w-10 h-10 rounded-2xl text-white flex items-center justify-center shrink-0 shadow-sm"
                        style={{ backgroundColor: business.brand_color || "#111827" }}
                      >
                        <Palette className="w-5 h-5" />
                      </span>
                      <div>
                        <div className="font-semibold text-sm text-neutral-950">
                          Цвет бренда на витрине
                        </div>
                        <p className="text-xs text-slate-500 mt-0.5">
                          Подбирается автоматически при загрузке логотипа или выбирается вручную — в этот цвет окрасятся кнопки и акценты вашей витрины.
                        </p>
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {BRAND_COLOR_PRESETS.map((preset) => {
                      const active =
                        (business.brand_color || "#111827").toLowerCase() ===
                        preset.hex.toLowerCase();
                      return (
                        <button
                          key={preset.hex}
                          type="button"
                          onClick={() => handleSaveBrandColor(preset.hex)}
                          title={preset.name}
                          className={`w-9 h-9 rounded-xl flex items-center justify-center transition border-2 ${
                            active
                              ? "border-neutral-950 scale-110 shadow-sm"
                              : "border-transparent hover:scale-105"
                          }`}
                          style={{ backgroundColor: preset.hex }}
                        >
                          {active && <Check className="w-4 h-4 text-white" />}
                        </button>
                      );
                    })}

                    {/* Custom color input */}
                    <label
                      className="inline-flex items-center gap-2 px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-semibold text-neutral-800 cursor-pointer transition"
                      title="Выбрать свой оттенок"
                    >
                      <input
                        type="color"
                        value={business.brand_color || "#111827"}
                        onChange={(e) =>
                          setBusiness({ ...business, brand_color: e.target.value })
                        }
                        onBlur={(e) => handleSaveBrandColor(e.target.value)}
                        className="w-5 h-5 rounded cursor-pointer border-0 bg-transparent p-0"
                      />
                      <span className="font-mono uppercase text-[11px]">
                        {business.brand_color || "#111827"}
                      </span>
                    </label>
                  </div>

                  {business.logo_url && (
                    <button
                      type="button"
                      onClick={handleAutoPickBrandColor}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-neutral-900 text-xs font-semibold transition"
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      <span>Взять цвет из логотипа автоматически</span>
                    </button>
                  )}
                </div>

                {/* Text Profile Fields */}
                <div className="tb-panel space-y-4">
                  <div className="grid sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-medium text-slate-600 mb-1">
                        Название компании
                      </label>
                      <input
                        type="text"
                        value={business.name}
                        onChange={(e) => setBusiness({ ...business, name: e.target.value })}
                        className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm"
                        required
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-600 mb-1">
                        Сфера деятельности
                      </label>
                      <select
                        value={business.category || BUSINESS_CATEGORIES[0]}
                        onChange={(e) =>
                          setBusiness({ ...business, category: e.target.value })
                        }
                        className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm bg-white"
                      >
                        {BUSINESS_CATEGORIES.map((cat) => (
                          <option key={cat} value={cat}>
                            {cat}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div className="grid sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-medium text-slate-600 mb-1">
                        Город
                      </label>
                      <select
                        value={business.city || "Алматы"}
                        onChange={(e) => setBusiness({ ...business, city: e.target.value })}
                        className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm bg-white"
                      >
                        {KZ_CITIES.map((city) => (
                          <option key={city} value={city}>
                            {city}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-600 mb-1">
                        Краткий слоган
                      </label>
                      <input
                        type="text"
                        value={business.tagline}
                        onChange={(e) =>
                          setBusiness({ ...business, tagline: e.target.value })
                        }
                        placeholder="Авторские букеты с доставкой"
                        className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1">
                      Подробное описание услуг
                    </label>
                    <textarea
                      rows={3}
                      value={business.services_description}
                      onChange={(e) =>
                        setBusiness({ ...business, services_description: e.target.value })
                      }
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm"
                    />
                  </div>

                  <div className="grid sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-medium text-slate-600 mb-1">
                        Адрес
                      </label>
                      <input
                        type="text"
                        value={business.address}
                        onChange={(e) =>
                          setBusiness({ ...business, address: e.target.value })
                        }
                        placeholder="ул. Абая 50"
                        className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-600 mb-1">
                        График работы
                      </label>
                      <input
                        type="text"
                        value={business.working_hours}
                        onChange={(e) =>
                          setBusiness({ ...business, working_hours: e.target.value })
                        }
                        placeholder="Ежедневно 09:00 – 21:00"
                        className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm"
                      />
                    </div>
                  </div>

                  <div className="pt-3 border-t border-slate-100 space-y-3">
                    <div>
                      <div className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                        Юридические реквизиты продавца (видны клиентам в меню «О магазине»)
                      </div>
                      <p className="text-[11px] text-slate-500 mt-0.5">
                        Повышает доверие покупателей и соответствует требованиям Закона РК «О защите прав потребителей».
                      </p>
                    </div>
                    <div className="grid sm:grid-cols-2 gap-4">
                      <div>
                        <label className="block text-xs font-medium text-slate-600 mb-1">
                          Наименование ИП / ТОО
                        </label>
                        <input
                          type="text"
                          value={business.legal_name || ""}
                          onChange={(e) =>
                            setBusiness({ ...business, legal_name: e.target.value })
                          }
                          placeholder="ИП «Иванов» или ТОО «Альфа»"
                          className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-600 mb-1">
                          ИИН / БИН (12 цифр)
                        </label>
                        <input
                          type="text"
                          inputMode="numeric"
                          maxLength={12}
                          value={business.bin_iin || ""}
                          onChange={(e) =>
                            setBusiness({
                              ...business,
                              bin_iin: e.target.value.replace(/\D/g, "").slice(0, 12),
                            })
                          }
                          placeholder="123456789012"
                          className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm font-mono"
                        />
                      </div>
                    </div>
                  </div>

                  <button
                    type="submit"
                    className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 py-3 rounded-2xl bg-neutral-950 text-white text-sm font-semibold hover:bg-neutral-800 transition"
                  >
                    <Save className="w-4 h-4" />
                    Сохранить изменения
                  </button>
                </div>
              </form>
            )}

            {/* SUB-SECTION: CONTACTS & SOCIALS */}
            {settingsSection === "contacts" && (
              <form onSubmit={handleSaveBusiness} className="space-y-4 max-w-xl">
                <h1 className="text-2xl font-bold text-neutral-950">Соцсети и контакты</h1>
                <p className="text-xs text-slate-500">
                  Заполненные поля автоматически появятся красивыми кнопками под обложкой
                  вашей витрины.
                </p>
                <div className="tb-panel space-y-4">
                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1">
                      Instagram (ник или ссылка)
                    </label>
                    <input
                      type="text"
                      value={business.instagram || ""}
                      onChange={(e) =>
                        setBusiness({ ...business, instagram: e.target.value })
                      }
                      placeholder="@maks_auto_kz или https://instagram.com/..."
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1">
                      WhatsApp (номер телефона)
                    </label>
                    <input
                      type="tel"
                      value={business.whatsapp}
                      onChange={(e) => setBusiness({ ...business, whatsapp: e.target.value })}
                      placeholder="+7 707 123 45 67"
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1">
                      Telegram (логин или ссылка)
                    </label>
                    <input
                      type="text"
                      value={business.telegram}
                      onChange={(e) => setBusiness({ ...business, telegram: e.target.value })}
                      placeholder="@my_business"
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1">
                      Телефон для звонков
                    </label>
                    <input
                      type="tel"
                      value={business.phone}
                      onChange={(e) => setBusiness({ ...business, phone: e.target.value })}
                      placeholder="+7 707 123 45 67"
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm"
                    />
                  </div>
                  <button
                    type="submit"
                    className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 py-3 rounded-2xl bg-neutral-950 text-white text-sm font-semibold hover:bg-neutral-800 transition"
                  >
                    <Save className="w-4 h-4" />
                    Сохранить контакты
                  </button>
                </div>
              </form>
            )}

            {/* SUB-SECTION: PAYMENTS & INVOICE SLIDE SETTINGS */}
            {settingsSection === "payments" && (
              <div className="tb-stack">
                {paymentPanel === "menu" && <PayOverview
                  settings={savedPayment} error={dataErrors.orders} orders={ordersInPeriod(orders,payPeriod)}
                  periodPicker={periodPicker(payPeriod,setPayPeriod)}
                  configure={panel => {remember(); setPaymentPanel(panel);}}
                  create={openCreateInvoiceModal}
                  analytics={() => {remember();setAnalyticsPeriod(payPeriod);setActiveTab("analytics");}}
                  showOrders={filter => {
                    remember();
                    setOrdersSubTab("orders");
                    setOrderFocus(filter === "invoice" ? null : filter);
                    setOrderSourceFilter(filter === "invoice" ? "invoice" : "all");
                    setShowOrdersArchive(false);
                    setActiveTab("orders");
                  }}
                />}
              <form hidden={paymentPanel === "menu"} onSubmit={event => {
                if (business.kaspi_pay_link) {
                  const url = document.createElement("input");
                  url.type = "url";
                  url.value = business.kaspi_pay_link;
                  if (!url.validity.valid) {
                    event.preventDefault();
                    setPaymentPanel("kaspi");
                    return;
                  }
                }
                void handleSavePaymentSettings(event);
              }} className="space-y-4 max-w-2xl">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <h1 className="text-2xl font-bold text-tiyin-ink">
                      {{ menu: "Оплата", kaspi: "Kaspi Pay", halyk: "Halyk ePay", freedom: "Freedom Pay", invoice: "Страница счёта" }[paymentPanel]}
                    </h1>
                    <p className="text-xs sm:text-sm text-tiyin-muted mt-0.5">
                      Настройте приём платежей и внешний вид страницы счёта для клиентов из WhatsApp.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={openCreateInvoiceModal}
                    className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-full bg-[#1D1D1F] hover:bg-[#2C2C2E] text-white text-xs font-semibold shrink-0 tiyin-press self-start"
                  >
                    <Plus className="w-4 h-4" />
                    <span>Выставить счёт</span>
                  </button>
                </div>

                {/* INVOICE SLIDE CONSTRUCTOR */}
                <div hidden={paymentPanel !== "invoice"} className="ui-panel p-5  shadow-[0_1px_2px_rgba(0,0,0,0.03)] space-y-4">
                  <div className="flex items-start gap-3">
                    <span className="w-9 h-9 rounded-[11px] bg-[#0071E3]/[0.1] text-[#0071E3] flex items-center justify-center shrink-0">
                      <Receipt className="w-4 h-4" />
                    </span>
                    <div>
                      <div className="font-semibold text-sm text-tiyin-ink">
                        Настройка страницы счёта для клиента
                      </div>
                      <div className="text-xs text-tiyin-muted mt-0.5">
                        Выберите, какие банки, контакты и поля увидит клиент, когда откроет ссылку на оплату
                      </div>
                    </div>
                  </div>

                  {/* Banks shown on invoice */}
                  <div className="space-y-2">
                    <div className="text-[11px] font-semibold uppercase tracking-wider text-tiyin-muted">
                      Способы оплаты на странице счёта
                    </div>
                    <div className="grid sm:grid-cols-3 gap-2">
                      <label className="flex items-center justify-between gap-2 p-3 rounded-[13px] bg-tiyin-bg border border-[#E5E5EA]/80 cursor-pointer">
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-tiyin-ink">Kaspi Pay</div>
                          <div className="text-[10px] text-tiyin-muted">
                            {business.kaspi_pay_link?.trim() ? "Подключён" : "Не настроен"}
                          </div>
                        </div>
                        <input
                          type="checkbox"
                          checked={invShowKaspi}
                          onChange={(e) => setInvShowKaspi(e.target.checked)}
                          className="w-4 h-4 accent-[#0071E3]"
                        />
                      </label>

                      <label className="flex items-center justify-between gap-2 p-3 rounded-[13px] bg-tiyin-bg border border-[#E5E5EA]/80 cursor-pointer">
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-tiyin-ink">Halyk ePay</div>
                          <div className="text-[10px] text-tiyin-muted">
                            {halykApiEnabled ? "Apple / Google Pay" : "Не настроен"}
                          </div>
                        </div>
                        <input
                          type="checkbox"
                          checked={invShowHalyk}
                          onChange={(e) => setInvShowHalyk(e.target.checked)}
                          className="w-4 h-4 accent-[#0071E3]"
                        />
                      </label>

                      <label className="flex items-center justify-between gap-2 p-3 rounded-[13px] bg-tiyin-bg border border-[#E5E5EA]/80 cursor-pointer">
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-tiyin-ink">Freedom Pay</div>
                          <div className="text-[10px] text-tiyin-muted">
                            {freedomApiEnabled ? "Apple / Google Pay" : "Не настроен"}
                          </div>
                        </div>
                        <input
                          type="checkbox"
                          checked={invShowFreedom}
                          onChange={(e) => setInvShowFreedom(e.target.checked)}
                          className="w-4 h-4 accent-[#0071E3]"
                        />
                      </label>
                    </div>
                  </div>

                  {/* Card blocks & fields */}
                  <div className="space-y-2">
                    <div className="text-[11px] font-semibold uppercase tracking-wider text-tiyin-muted">
                      Блоки и поля в счёте
                    </div>
                    <div className="rounded-[14px] border border-[#E5E5EA] divide-y divide-[#E5E5EA]/70 overflow-hidden">
                      <label className="px-3.5 py-2.5 bg-[#FBFBFD] flex items-center justify-between gap-3 cursor-pointer">
                        <div>
                          <div className="text-xs font-semibold text-tiyin-ink">Логотип компании</div>
                          <div className="text-[11px] text-tiyin-muted">Показывать аватар бренда в шапке счёта</div>
                        </div>
                        <input
                          type="checkbox"
                          checked={invShowLogo}
                          onChange={(e) => setInvShowLogo(e.target.checked)}
                          className="w-4 h-4 accent-[#0071E3]"
                        />
                      </label>

                      <label className="px-3.5 py-2.5 bg-[#FBFBFD] flex items-center justify-between gap-3 cursor-pointer">
                        <div>
                          <div className="text-xs font-semibold text-tiyin-ink">Адрес и 2ГИС компании</div>
                          <div className="text-[11px] text-tiyin-muted">Отключите, если работаете онлайн или на выезд</div>
                        </div>
                        <input
                          type="checkbox"
                          checked={invShowAddress}
                          onChange={(e) => setInvShowAddress(e.target.checked)}
                          className="w-4 h-4 accent-[#0071E3]"
                        />
                      </label>

                      <label className="px-3.5 py-2.5 bg-[#FBFBFD] flex items-center justify-between gap-3 cursor-pointer">
                        <div>
                          <div className="text-xs font-semibold text-tiyin-ink">Телефон и WhatsApp продавца</div>
                          <div className="text-[11px] text-tiyin-muted">Кнопки быстрой связи с вами внутри счёта</div>
                        </div>
                        <input
                          type="checkbox"
                          checked={invShowContacts}
                          onChange={(e) => setInvShowContacts(e.target.checked)}
                          className="w-4 h-4 accent-[#0071E3]"
                        />
                      </label>

                      <label className="px-3.5 py-2.5 bg-[#FBFBFD] flex items-center justify-between gap-3 cursor-pointer">
                        <div>
                          <div className="text-xs font-semibold text-tiyin-ink">Поле телефона клиента</div>
                          <div className="text-[11px] text-tiyin-muted">Для квитанции и сохранения клиента в вашу базу</div>
                        </div>
                        <input
                          type="checkbox"
                          checked={invShowClientPhone}
                          onChange={(e) => setInvShowClientPhone(e.target.checked)}
                          className="w-4 h-4 accent-[#0071E3]"
                        />
                      </label>

                      <label className="px-3.5 py-2.5 bg-[#FBFBFD] flex items-center justify-between gap-3 cursor-pointer">
                        <div>
                          <div className="text-xs font-semibold text-tiyin-ink">
                            Доставка и адрес клиента
                          </div>
                          <div className="text-[11px] text-tiyin-muted">
                            Тариф из «Настройки → Доставка»:{" "}
                            <strong className="text-tiyin-ink">
                              {evaluateClientDelivery({ ...business, delivery_enabled: true }, 0).shortBadge || "Бесплатно"}
                            </strong>
                            {business.delivery_api_enabled ? " · Яндекс Доставка" : ""}
                          </div>
                        </div>
                        <input
                          type="checkbox"
                          checked={invDeliveryEnabled}
                          onChange={(e) => setInvDeliveryEnabled(e.target.checked)}
                          className="w-4 h-4 accent-[#0071E3]"
                        />
                      </label>

                      <label className="px-3.5 py-2.5 bg-[#FBFBFD] flex items-center justify-between gap-3 cursor-pointer">
                        <div>
                          <div className="text-xs font-semibold text-tiyin-ink">
                            Кэшбэк и списание бонусов в счёте
                          </div>
                          <div className="text-[11px] text-tiyin-muted">
                            {cashbackEnabled
                              ? `Активен (${cashbackPercent}% кэшбэк · списание до ${cashbackMaxRedeem}%)`
                              : "Сначала включите кэшбэк в «Настройки → Кэшбэк и бонусы»"}
                          </div>
                        </div>
                        <input
                          type="checkbox"
                          checked={invCashbackEnabled}
                          onChange={(e) => setInvCashbackEnabled(e.target.checked)}
                          className="w-4 h-4 accent-[#0071E3]"
                        />
                      </label>
                    </div>
                  </div>
                </div>

                {/* Why Online API Payments Banner */}
                <div hidden={paymentPanel !== "halyk" && paymentPanel !== "freedom"} className="tb-hero">
                  <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-emerald-400">
                    <ShieldCheck className="w-4 h-4" />
                    <span>Почему онлайн-оплата (Halyk ePay / Freedom Pay) удобнее</span>
                  </div>
                  <div className="grid sm:grid-cols-3 gap-2.5 text-xs text-white/85">
                    <div className="bg-white/[0.07] rounded-2xl p-3">
                      <div className="font-semibold text-white mb-0.5">Оплата в 1 клик</div>
                      Клиент платит картой любого банка, Apple Pay или Google Pay прямо на витрине.
                    </div>
                    <div className="bg-white/[0.07] rounded-2xl p-3">
                      <div className="font-semibold text-white mb-0.5">Без проверки чеков</div>
                      Банк сам мгновенно подтверждает оплату — заказ сразу приходит в Telegram со статусом «Оплачено».
                    </div>
                    <div className="bg-white/[0.07] rounded-2xl p-3">
                      <div className="font-semibold text-white mb-0.5">0% от TIYIN</div>
                      Деньги поступают напрямую на ваш счёт ИП/ТОО в банке по вашему тарифу эквайринга.
                    </div>
                  </div>
                  <div className="text-[11px] text-white/70 pt-1 border-t border-white/10 leading-relaxed">
                    Безопасность: TIYIN не хранит данные карт покупателей и не удерживает ваши деньги. API-ключи шифруются на сервере (AES-256-GCM) — используйте ключи <strong>только для приёма платежей</strong> (без прав вывода).
                  </div>
                </div>

                {/* 1. KASPI PAY */}
                <div hidden={paymentPanel !== "kaspi"} className="tb-panel space-y-4">
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <span className="w-10 h-10 rounded-xl bg-[#F14635] text-white font-extrabold text-sm flex items-center justify-center shrink-0">
                        K
                      </span>
                      <div>
                        <div className="font-bold text-neutral-950">Kaspi Pay (ссылка QR)</div>
                        <div className="text-xs text-slate-500">
                          Клиент переходит по ссылке, оплачивает и прикрепляет чек прямо на сайте
                        </div>
                      </div>
                    </div>
                    <span
                      className={`px-2.5 py-1 rounded-full text-xs font-semibold shrink-0 ${
                        business.kaspi_pay_link?.trim()
                          ? "bg-emerald-50 text-emerald-700"
                          : "bg-slate-100 text-slate-500"
                      }`}
                    >
                      {business.kaspi_pay_link?.trim() ? "Активен" : "Выкл"}
                    </span>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1">
                      Ссылка на ваш Kaspi Pay QR
                    </label>
                    <input
                      type="url"
                      disabled={paymentPanel !== "kaspi"}
                      value={business.kaspi_pay_link || ""}
                      onChange={(e) =>
                        setBusiness({ ...business, kaspi_pay_link: e.target.value })
                      }
                      placeholder="https://pay.kaspi.kz/pay/..."
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-neutral-900"
                    />
                    <p className="text-[11px] text-slate-400 mt-1.5">
                      В целях безопасности клиент не сможет перейти к оплате Kaspi Pay, пока не укажет свой номер телефона. Загруженный чек автоматически придёт вам в «Заказы» и в Telegram.
                    </p>
                  </div>
                </div>

                {/* PRO GATE BANNER FOR BANK APIS */}
                {!hasActiveProAccess(business) && (
                  <div hidden={paymentPanel !== "halyk" && paymentPanel !== "freedom"} className="rounded-3xl bg-amber-50 border border-amber-200 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="space-y-0.5">
                      <div className="text-xs font-bold text-amber-950">
                        API банков (Halyk ePay и Freedom Pay) — функция тарифа «Бизнес PRO»
                      </div>
                      <div className="text-[11px] text-amber-900/85">
                        На «Базовом» тарифе (990 ₸) доступен Kaspi Pay по ссылке. Включите PRO (1 месяц бесплатно), чтобы принимать карты и Apple/Google Pay автоматически.
                      </div>
                    </div>
                    {canActivateFreeProTrial(business) && (
                      <button
                        type="button"
                        disabled={activatingPro}
                        onClick={handleActivateProTrial}
                        className="px-4 py-2 rounded-xl ui-primary  text-xs font-bold shrink-0 transition disabled:opacity-50"
                      >
                        {activatingPro ? "Включаем..." : "Включить PRO (1 мес. 0 ₸)"}
                      </button>
                    )}
                  </div>
                )}

                {/* 2. HALYK EPAY API */}
                <div hidden={paymentPanel !== "halyk"} className="tb-panel space-y-4">
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <span className="w-10 h-10 rounded-xl bg-[#00805F] text-white font-extrabold text-sm flex items-center justify-center shrink-0">
                        H
                      </span>
                      <div>
                        <div className="font-bold text-neutral-950">Halyk ePay (Онлайн-оплата API)</div>
                        <div className="text-xs text-slate-500">
                          Автоматический приём карт Visa/Mastercard, Apple Pay, Google Pay
                        </div>
                      </div>
                    </div>

                    <label className="inline-flex items-center gap-2 cursor-pointer shrink-0">
                      <span className="text-xs font-semibold text-slate-600">
                        {halykApiEnabled ? "Вкл" : "Выкл"}
                      </span>
                      <input
                        type="checkbox"
                        checked={halykApiEnabled}
                        onChange={(e) => setHalykApiEnabled(e.target.checked)}
                        className="w-5 h-5 rounded border-slate-300 accent-[#00805F]"
                      />
                    </label>
                  </div>

                  {/* Test / Production mode toggle */}
                  <div className="flex items-center justify-between gap-3 bg-slate-50 rounded-2xl px-3.5 py-2.5 border border-slate-200/70">
                    <div>
                      <div className="text-xs font-semibold text-neutral-900">
                        Режим работы Halyk ePay
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {halykTestMode
                          ? "Тестовый режим (для проверки ключей перед запуском)"
                          : "Боевой режим (принимаются реальные платежи)"}
                      </div>
                    </div>
                    <div className="inline-flex p-0.5 rounded-xl bg-slate-200/80">
                      <button
                        type="button"
                        onClick={() => setHalykTestMode(true)}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition ${
                          halykTestMode
                            ? "bg-white text-neutral-950 shadow-sm"
                            : "text-slate-600"
                        }`}
                      >
                        Тест
                      </button>
                      <button
                        type="button"
                        onClick={() => setHalykTestMode(false)}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition ${
                          !halykTestMode
                            ? "bg-[#00805F] text-white shadow-sm"
                            : "text-slate-600"
                        }`}
                      >
                        Боевой
                      </button>
                    </div>
                  </div>

                  <div className="grid sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-slate-600 mb-1">
                        Client ID
                      </label>
                      <input
                        type="text"
                        value={halykClientId}
                        onChange={(e) => setHalykClientId(e.target.value)}
                        placeholder="Например: myshop_client"
                        className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-neutral-900"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-600 mb-1">
                        Terminal ID
                      </label>
                      <input
                        type="text"
                        value={halykTerminalId}
                        onChange={(e) => setHalykTerminalId(e.target.value)}
                        placeholder="Например: 67e34d63-..."
                        className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-neutral-900"
                      />
                    </div>
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="block text-xs font-medium text-slate-600">
                        Client Secret (API ключ)
                      </label>
                      {halykHasSecret && (
                        <span className="text-[11px] font-semibold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-md">
                          Ключ сохранён (защищён)
                        </span>
                      )}
                    </div>
                    <input
                      type="password"
                      value={halykClientSecret}
                      onChange={(e) => setHalykClientSecret(e.target.value)}
                      placeholder={
                        halykHasSecret
                          ? "Оставьте пустым, чтобы не менять сохранённый ключ"
                          : "Вставьте Client Secret от Halyk Bank"
                      }
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-neutral-900"
                    />
                  </div>

                  {/* Collapsible guide for Halyk */}
                  <div className="rounded-2xl border border-emerald-200/70 bg-emerald-50/50 overflow-hidden">
                    <button
                      type="button"
                      onClick={() => setShowHalykGuide((prev) => !prev)}
                      className="w-full px-3.5 py-2.5 flex items-center justify-between text-xs font-semibold text-emerald-900"
                    >
                      <span>Как получить API ключи в Halyk Bank (3 шага)</span>
                      {showHalykGuide ? (
                        <ChevronUp className="w-4 h-4" />
                      ) : (
                        <ChevronDown className="w-4 h-4" />
                      )}
                    </button>
                    {showHalykGuide && (
                      <div className="px-3.5 pb-3.5 text-[11px] text-emerald-950 space-y-1.5 leading-relaxed border-t border-emerald-200/50 pt-2.5">
                        <div>
                          1. Откройте приложение <strong>Onlinebank</strong> (Halyk для бизнеса) → раздел <strong>«Интернет-эквайринг / ePay»</strong> и подайте заявку на подключение онлайн-оплаты для сайта <span className="font-mono">tiyin.kz/{business.slug}</span>.
                        </div>
                        <div>
                          2. После одобрения банк пришлёт на почту 3 параметра: <strong>Client ID</strong>, <strong>Client Secret</strong> и <strong>Terminal ID</strong> (сначала тестовые, затем боевые).
                        </div>
                        <div>
                          3. Вставьте их в поля выше, включите переключатель Halyk ePay и нажмите <strong>Сохранить</strong>. Всё остальное (получение токена, окно оплаты и мгновенное подтверждение в Telegram) TIYIN сделает сам.
                        </div>
                      </div>
                    )}
                  </div>
                </div>

                {/* 3. FREEDOM PAY API */}
                <div hidden={paymentPanel !== "freedom"} className="tb-panel space-y-4">
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <span className="w-10 h-10 rounded-xl bg-[#00B140] text-white font-extrabold text-sm flex items-center justify-center shrink-0">
                        F
                      </span>
                      <div>
                        <div className="font-bold text-neutral-950">Freedom Pay (Freedom Bank API)</div>
                        <div className="text-xs text-slate-500">
                          Приём карт всех банков РК, Apple Pay, Google Pay, Freedom рассрочка
                        </div>
                      </div>
                    </div>

                    <label className="inline-flex items-center gap-2 cursor-pointer shrink-0">
                      <span className="text-xs font-semibold text-slate-600">
                        {freedomApiEnabled ? "Вкл" : "Выкл"}
                      </span>
                      <input
                        type="checkbox"
                        checked={freedomApiEnabled}
                        onChange={(e) => setFreedomApiEnabled(e.target.checked)}
                        className="w-5 h-5 rounded border-slate-300 accent-[#00B140]"
                      />
                    </label>
                  </div>

                  {/* Test / Production mode toggle */}
                  <div className="flex items-center justify-between gap-3 bg-slate-50 rounded-2xl px-3.5 py-2.5 border border-slate-200/70">
                    <div>
                      <div className="text-xs font-semibold text-neutral-900">
                        Режим работы Freedom Pay
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {freedomTestMode
                          ? "Тестовый режим (pg_testing_mode = 1)"
                          : "Боевой режим (принимаются реальные платежи)"}
                      </div>
                    </div>
                    <div className="inline-flex p-0.5 rounded-xl bg-slate-200/80">
                      <button
                        type="button"
                        onClick={() => setFreedomTestMode(true)}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition ${
                          freedomTestMode
                            ? "bg-white text-neutral-950 shadow-sm"
                            : "text-slate-600"
                        }`}
                      >
                        Тест
                      </button>
                      <button
                        type="button"
                        onClick={() => setFreedomTestMode(false)}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition ${
                          !freedomTestMode
                            ? "bg-[#00B140] text-white shadow-sm"
                            : "text-slate-600"
                        }`}
                      >
                        Боевой
                      </button>
                    </div>
                  </div>

                  <div className="grid sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-slate-600 mb-1">
                        Merchant ID (ID магазина)
                      </label>
                      <input
                        type="text"
                        value={freedomMerchantId}
                        onChange={(e) => setFreedomMerchantId(e.target.value)}
                        placeholder="Например: 551234"
                        className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-neutral-900"
                      />
                    </div>
                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <label className="block text-xs font-medium text-slate-600">
                          Secret Key (для приёма)
                        </label>
                        {freedomHasSecret && (
                          <span className="text-[10px] font-semibold text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded">
                            Сохранён
                          </span>
                        )}
                      </div>
                      <input
                        type="password"
                        value={freedomSecretKey}
                        onChange={(e) => setFreedomSecretKey(e.target.value)}
                        placeholder={
                          freedomHasSecret
                            ? "Оставьте пустым, чтобы не менять"
                            : "Секретный ключ магазина"
                        }
                        className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-neutral-900"
                      />
                    </div>
                  </div>

                  {/* Collapsible guide for Freedom Pay */}
                  <div className="rounded-2xl border border-emerald-200/70 bg-emerald-50/50 overflow-hidden">
                    <button
                      type="button"
                      onClick={() => setShowFreedomGuide((prev) => !prev)}
                      className="w-full px-3.5 py-2.5 flex items-center justify-between text-xs font-semibold text-emerald-900"
                    >
                      <span>Как получить API ключи в Freedom Bank / Freedom Pay (3 шага)</span>
                      {showFreedomGuide ? (
                        <ChevronUp className="w-4 h-4" />
                      ) : (
                        <ChevronDown className="w-4 h-4" />
                      )}
                    </button>
                    {showFreedomGuide && (
                      <div className="px-3.5 pb-3.5 text-[11px] text-emerald-950 space-y-1.5 leading-relaxed border-t border-emerald-200/50 pt-2.5">
                        <div>
                          1. Оставьте заявку на сайте <strong>freedompay.kz</strong> (для ИП или ТОО), укажите адрес витрины <span className="font-mono">https://tiyin.kz/{business.slug}</span>.
                        </div>
                        <div>
                          2. После подписания договора войдите в личный кабинет Freedom Pay → <strong>«Настройки магазина»</strong> и скопируйте <strong>ID магазина (Merchant ID)</strong> и <strong>Секретный ключ для приёма платежей (Secret Key)</strong>.
                        </div>
                        <div>
                          3. Вставьте их выше, включите Freedom Pay и нажмите <strong>Сохранить</strong>. Подтверждение оплаты и отправка заказа в Telegram сработают автоматически.
                        </div>
                      </div>
                    )}
                  </div>
                </div>

                {paymentSaveError && (
                  <div className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-2xl px-4 py-3">
                    {paymentSaveError}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={savingPayments}
                  className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 py-3.5 rounded-2xl bg-neutral-950 text-white text-sm font-semibold hover:bg-neutral-800 disabled:opacity-50 transition shadow-sm"
                >
                  <Save className="w-4 h-4" />
                  {savingPayments ? "Сохраняем..." : "Сохранить настройки оплаты"}
                </button>
              </form>
              </div>
            )}

            {/* SUB-SECTION: YANDEX DELIVERY (BYOK) */}
            {settingsSection === "delivery" && (
              <div className="tb-stack">
                {deliveryPanel === "menu" ? <><h1 className="tb-title">Доставка</h1>
                  <Summary kind="delivery" title={business.delivery_enabled ? "Доставка включена" : "Доставка выключена"}>
                    {dataErrors.delivery ? "Не удалось загрузить доставки" : `Заказов с доставкой · ${Object.keys(deliveriesByOrder).length}`}
                  </Summary><div className="tb-card tb-menu">
                  <MenuRow icon={<Truck />} title="TIYIN Доставка" description="Диспетчерская, курьеры, зарплата и точка А"
                    href={preview ? "/design-system/business-preview/delivery" : "/delivery"} />
                  <MenuRow icon={<Truck />} title="Яндекс Доставка" description="Подключение и точка забора" onClick={() => {remember();setDeliveryPanel("yandex")}} />
                  <MenuRow icon={<Receipt />} title="Тарифы для покупателей" description="Стоимость доставки и бесплатный порог" onClick={() => {remember();setDeliveryPanel("rates")}} />
                </div></> : null}
                <div hidden={deliveryPanel === "menu"}>              <YandexDeliverySettings view={deliveryPanel === "rates" ? "rates" : "yandex"}
                accessToken={accessToken}
                business={business}
                onBusinessUpdate={(patch) =>
                  setBusiness((prev) => (prev ? { ...prev, ...patch } : prev))
                }
                onNotice={showNotice}
                onActivateProTrial={handleActivateProTrial}
                activatingPro={activatingPro}
              />
                </div>
              </div>
            )}

            {/* SUB-SECTION: CASHBACK & LOYALTY PROGRAM */}
            {settingsSection === "cashback" && (<>
              <Summary kind="cashback" title={cashbackEnabled ? "Кешбэк · " + cashbackPercent + "%" : "Кешбэк выключен"}>
                {cashbackEnabled ? `Лимит списания · ${cashbackMaxRedeem}%` : "Настройки программы лояльности"}
              </Summary>
              <form
                onSubmit={handleSaveCashbackSettings}
                className="tb-panel space-y-5"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-start gap-3">
                    <span className="w-11 h-11 rounded-2xl bg-emerald-50 text-emerald-700 flex items-center justify-center shrink-0">
                      <Gift className="w-5 h-5" />
                    </span>
                    <div>
                      <h1 className="text-lg sm:text-xl font-bold text-neutral-950">
                        Кэшбэк и бонусы (1 бонус = 1 ₸)
                      </h1>
                      <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">
                        Бонусы привязываются к номеру телефона клиента и начисляются автоматически только после подтверждённой оплаты.
                      </p>
                    </div>
                  </div>

                  <label className="inline-flex items-center gap-2 px-3.5 py-2 rounded-full bg-slate-100 border border-slate-200 cursor-pointer shrink-0">
                    <span className="text-xs font-bold text-neutral-900">
                      {cashbackEnabled ? "Вкл" : "Выкл"}
                    </span>
                    <input
                      type="checkbox"
                      checked={cashbackEnabled}
                      onChange={(e) => setCashbackEnabled(e.target.checked)}
                      className="w-4 h-4 accent-emerald-600"
                    />
                  </label>
                </div>

                {/* Percent presets */}
                <div className="space-y-2">
                  <label className="text-xs font-bold text-neutral-900 block">
                    Процент начисления с покупок
                  </label>
                  <div className="flex flex-wrap items-center gap-2">
                    {["3", "5", "10"].map((pctOpt) => (
                      <button
                        key={pctOpt}
                        type="button"
                        onClick={() => setCashbackPercent(pctOpt)}
                        className={`px-4 py-2 rounded-xl text-xs font-bold border transition ${
                          cashbackPercent === pctOpt
                            ? "bg-neutral-950 text-white border-neutral-950"
                            : "bg-slate-50 text-neutral-800 border-slate-200 hover:bg-slate-100"
                        }`}
                      >
                        {pctOpt}%
                      </button>
                    ))}
                    <div className="flex items-center gap-1.5 bg-slate-50 border border-slate-200 rounded-xl px-3 py-1.5">
                      <span className="text-xs text-slate-500">Свой:</span>
                      <input
                        type="number"
                        min={1}
                        max={50}
                        step={0.5}
                        value={cashbackPercent}
                        onChange={(e) => setCashbackPercent(e.target.value)}
                        className="w-14 bg-transparent text-xs font-bold text-neutral-950 focus:outline-none"
                      />
                      <span className="text-xs font-bold text-slate-500">%</span>
                    </div>
                  </div>
                </div>

                {/* Max redeem percent */}
                <div className="space-y-2">
                  <label className="text-xs font-bold text-neutral-900 block">
                    Сколько от суммы заказа можно оплатить бонусами
                  </label>
                  <div className="flex flex-wrap items-center gap-2">
                    {[30, 50, 100].map((redeemOpt) => (
                      <button
                        key={redeemOpt}
                        type="button"
                        onClick={() => setCashbackMaxRedeem(redeemOpt)}
                        className={`px-4 py-2 rounded-xl text-xs font-bold border transition ${
                          cashbackMaxRedeem === redeemOpt
                            ? "bg-neutral-950 text-white border-neutral-950"
                            : "bg-slate-50 text-neutral-800 border-slate-200 hover:bg-slate-100"
                        }`}
                      >
                        До {redeemOpt}%
                      </button>
                    ))}
                  </div>
                </div>

                {/* Welcome bonus */}
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-neutral-900 block">
                    Приветственный бонус за первый оплаченный заказ (₸)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={100000}
                    step={50}
                    value={cashbackWelcomeBonus}
                    onChange={(e) => setCashbackWelcomeBonus(e.target.value)}
                    placeholder="500"
                    className="w-full sm:w-56 px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-sm font-bold text-neutral-950 focus:outline-none focus:bg-white focus:border-[#0071E3]"
                  />
                  <div className="text-[11px] text-slate-500">
                    Поставьте 0, если приветственный бонус не нужен.
                  </div>
                </div>

                {/* Expiration days */}
                <div className="space-y-2">
                  <label className="text-xs font-bold text-neutral-900 block">
                    Срок действия бонусов
                  </label>
                  <div className="flex flex-wrap items-center gap-2">
                    {[
                      { label: "Бессрочно", val: null },
                      { label: "30 дней", val: 30 },
                      { label: "60 дней", val: 60 },
                      { label: "90 дней", val: 90 },
                    ].map((expOpt) => (
                      <button
                        key={expOpt.label}
                        type="button"
                        onClick={() => setCashbackExpireDays(expOpt.val)}
                        className={`px-4 py-2 rounded-xl text-xs font-bold border transition ${
                          cashbackExpireDays === expOpt.val
                            ? "bg-neutral-950 text-white border-neutral-950"
                            : "bg-slate-50 text-neutral-800 border-slate-200 hover:bg-slate-100"
                        }`}
                      >
                        {expOpt.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Live example card */}
                <div className="rounded-2xl bg-emerald-50/80 border border-emerald-200/80 p-3.5 text-xs text-emerald-950 leading-relaxed">
                  💡 <strong>Пример расчёта:</strong> с заказа на <strong>10 000 ₸</strong> клиент получит{" "}
                  <strong>{formatKZT(Math.floor((10000 * Number(cashbackPercent || 5)) / 100))}</strong> кэшбэка сразу после подтверждения оплаты
                  {Number(cashbackWelcomeBonus || 0) > 0
                    ? ` (а за 1-й заказ — ещё +${formatKZT(Number(cashbackWelcomeBonus))} приветственных)`
                    : ""}
                  .
                </div>

                <button
                  type="submit"
                  disabled={savingCashback}
                  className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 py-3.5 rounded-2xl bg-neutral-950 text-white text-sm font-semibold hover:bg-neutral-800 disabled:opacity-50 transition shadow-sm"
                >
                  <Save className="w-4 h-4" />
                  {savingCashback ? "Сохраняем..." : "Сохранить настройки кэшбэка"}
                </button>
              </form></>
            )}

            {/* SUB-SECTION: CLIENTS */}
            {settingsSection === "clients" && (
              <div className="space-y-4">
                <h1 className="text-2xl font-bold text-neutral-950">База клиентов</h1>
                <div className="tb-table-panel">
                  <table className="tb-table w-full text-left text-sm">
                    <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-500">
                      <tr>
                        <th className="px-5 py-3">Клиент</th>
                        <th className="px-5 py-3">Телефон</th>
                        <th className="px-5 py-3">Заказов</th>
                        <th className="px-5 py-3">Сумма</th>
                        <th className="px-5 py-3">Последний заказ</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {clients.length === 0 ? (
                        <tr>
                          <td colSpan={5} className="px-5 py-8 text-center text-slate-500">
                            База клиентов пока пуста.
                          </td>
                        </tr>
                      ) : (
                        clients.map((c) => (
                          <tr key={c.id}>
                            <td className="px-5 py-3.5 font-medium text-neutral-950">
                              {c.name}
                            </td>
                            <td className="px-5 py-3.5 text-slate-600">{c.phone}</td>
                            <td className="px-5 py-3.5 text-slate-600">{c.orders_count}</td>
                            <td className="px-5 py-3.5 font-semibold text-neutral-950">
                              {formatKZT(c.total_spent)}
                            </td>
                            <td className="px-5 py-3.5 text-xs text-slate-500">
                              {formatDate(c.last_order_at)}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* SUB-SECTION: SHARE, QR & TRACKING LINKS */}
          </div>
        )}

        {activeTab === "catalog" && catalogPanel === "links" && (() => {
              const allSources = [
                {
                  key: "direct",
                  label: "Главная ссылка",
                  subtitle: `${origin.replace(/^https?:\/\//, "")}/${business.slug}`,
                  count: visitStats.directCount,
                  kind: "direct" as const,
                },
                {
                  key: "qr",
                  label: "QR-код витрины",
                  subtitle: "Сканирования с кассы, визиток и стендов",
                  count: visitStats.qrCount,
                  kind: "qr" as const,
                },
                ...trackingLinks.map((lnk) => ({
                  key: lnk.code,
                  label: lnk.label,
                  subtitle: `${origin.replace(/^https?:\/\//, "")}/${business.slug}?ref=${lnk.code}`,
                  count: visitStats.customCounts[lnk.code] || 0,
                  kind: "custom" as const,
                })),
              ];

              const totalTraffic = allSources.reduce((acc, s) => acc + s.count, 0);

              return (
                <div className="space-y-5">
                  <div>
                    <h1 className="text-[24px] font-bold tracking-[-0.025em] text-tiyin-ink">
                      Ссылка и QR-код витрины
                    </h1>
                    <p className="text-xs sm:text-sm text-tiyin-muted mt-0.5">
                      Делитесь витриной и отслеживайте, откуда приходят ваши клиенты
                    </p>
                  </div>

                  {/* 1. MAIN LINK + PRINTABLE QR */}
                  <div className="tb-panel flex flex-col md:flex-row items-center gap-6">
                    <div className="p-4 bg-white rounded-[18px] border border-[#E5E5EA] shadow-sm shrink-0">
                      <QRCodeSVG value={qrPublicUrl} size={168} />
                    </div>
                    <div className="flex-1 space-y-4 w-full">
                      <div>
                        <label className="text-xs font-medium text-tiyin-muted block mb-1.5">
                          Главная ссылка на витрину
                        </label>
                        <div className="flex flex-col sm:flex-row gap-2">
                          <input
                            type="text"
                            readOnly
                            value={publicUrl}
                            className="flex-1 px-3.5 py-2.5 rounded-[12px] bg-tiyin-bg border border-[#E5E5EA] text-sm text-tiyin-ink"
                          />
                          <button
                            type="button"
                            onClick={() => {
                              navigator.clipboard.writeText(publicUrl);
                              setCopied(true);
                              setTimeout(() => setCopied(false), 2000);
                            }}
                            className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-[12px] bg-[#1D1D1F] text-white text-sm font-semibold hover:bg-[#2C2C2E] tiyin-press shrink-0"
                          >
                            {copied ? (
                              <Check className="w-4 h-4" />
                            ) : (
                              <Copy className="w-4 h-4" />
                            )}
                            {copied ? "Скопировано" : "Копировать"}
                          </button>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2.5">
                        <button
                          type="button"
                          onClick={() => window.print()}
                          className="px-4 py-2 rounded-[12px] bg-tiyin-bg hover:bg-[#EBEBF0] border border-[#E5E5EA] text-xs sm:text-sm font-semibold text-tiyin-ink tiyin-press"
                        >
                          Распечатать QR-код
                        </button>
                        <span className="text-[11px] text-tiyin-muted">
                          Переходы по QR считаются отдельно от главной ссылки
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* 2. CUSTOM LINK GENERATOR WITH EXPLANATION */}
                  <div className="tb-panel space-y-4">
                    <div className="space-y-1.5">
                      <div className="flex items-center gap-2">
                        <span className="w-8 h-8 rounded-[10px] bg-[#0071E3]/[0.1] text-[#0071E3] flex items-center justify-center shrink-0">
                          <Link2 className="w-4 h-4" />
                        </span>
                        <h2 className="text-[16px] font-semibold text-tiyin-ink tracking-[-0.015em]">
                          Ссылки для рекламы и соцсетей
                        </h2>
                      </div>
                      <p className="text-xs sm:text-[13px] text-tiyin-muted leading-relaxed">
                        Создайте отдельную ссылку для любой площадки — TikTok, Instagram, шапка профиля, блогер или ваш сайт. Назовите её как угодно, скопируйте и разместите там, где нужно — счётчик ниже покажет, откуда приходит больше клиентов.
                      </p>
                    </div>

                    <form
                      onSubmit={handleCreateTrackingLink}
                      className="flex flex-col sm:flex-row gap-2"
                    >
                      <input
                        type="text"
                        value={newTrackLabel}
                        onChange={(e) => {
                          setNewTrackLabel(e.target.value);
                          if (trackLinkError) setTrackLinkError("");
                        }}
                        placeholder="Назовите ссылку (например: TikTok, Instagram, Сайт)"
                        maxLength={50}
                        className="flex-1 px-3.5 py-2.5 rounded-[12px] bg-tiyin-bg border border-[#E5E5EA] text-sm text-tiyin-ink placeholder:text-tiyin-muted focus:outline-none focus:bg-white focus:border-[#0071E3] transition"
                      />
                      <button
                        type="submit"
                        disabled={creatingTrackLink}
                        className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-[12px] bg-tiyin-blue hover:bg-[#0062C4] text-white text-sm font-semibold tiyin-press disabled:opacity-50 shrink-0"
                      >
                        <Plus className="w-4 h-4" />
                        <span>
                          {creatingTrackLink ? "Создаём..." : "Сгенерировать ссылку"}
                        </span>
                      </button>
                    </form>

                    {trackLinkError && (
                      <div className="text-xs text-[#FF3B30] font-medium">
                        {trackLinkError}
                      </div>
                    )}

                    {trackingLinks.length > 0 && (
                      <div className="rounded-[16px] border border-[#E5E5EA] divide-y divide-[#E5E5EA]/70 overflow-hidden">
                        {trackingLinks.map((lnk) => {
                          const fullTrackUrl = `${publicUrl}?ref=${lnk.code}`;
                          const isCopiedThis = copiedLinkCode === lnk.code;
                          return (
                            <div
                              key={lnk.id}
                              className="px-4 py-3 bg-[#FBFBFD] flex items-center justify-between gap-3"
                            >
                              <div className="min-w-0 flex-1">
                                <div className="text-sm font-semibold text-tiyin-ink truncate">
                                  {lnk.label}
                                </div>
                                <div className="text-xs text-tiyin-muted truncate mt-0.5">
                                  {fullTrackUrl.replace(/^https?:\/\//, "")}
                                </div>
                              </div>

                              <div className="flex items-center gap-1.5 shrink-0">
                                <button
                                  type="button"
                                  onClick={() => {
                                    navigator.clipboard.writeText(fullTrackUrl);
                                    setCopiedLinkCode(lnk.code);
                                    setTimeout(() => setCopiedLinkCode(null), 2000);
                                  }}
                                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[10px] bg-white hover:bg-tiyin-bg border border-[#E5E5EA] text-xs font-semibold text-tiyin-ink tiyin-press"
                                >
                                  {isCopiedThis ? (
                                    <>
                                      <Check className="w-3.5 h-3.5 text-[#34C759]" />
                                      <span className="text-[#248A3D]">Скопировано</span>
                                    </>
                                  ) : (
                                    <>
                                      <Copy className="w-3.5 h-3.5 text-tiyin-muted" />
                                      <span>Копировать</span>
                                    </>
                                  )}
                                </button>

                                <button
                                  type="button"
                                  onClick={() => handleDeleteTrackingLink(lnk.id)}
                                  title="Удалить ссылку"
                                  className="p-2 rounded-[10px] text-tiyin-muted hover:text-[#FF3B30] hover:bg-[#FF3B30]/[0.08] transition"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {/* 3. TRAFFIC FLOW COUNTER BY SOURCE */}
                  <div className="tb-panel space-y-4">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="flex items-center gap-2">
                        <span className="w-8 h-8 rounded-[10px] bg-tiyin-bg text-tiyin-ink flex items-center justify-center shrink-0">
                          <BarChart3 className="w-4 h-4" />
                        </span>
                        <div>
                          <h2 className="text-[16px] font-semibold text-tiyin-ink tracking-[-0.015em]">
                            Откуда приходят клиенты
                          </h2>
                          <p className="text-xs text-tiyin-muted">
                            Всего переходов за период:{" "}
                            <strong className="text-tiyin-ink tiyin-price">
                              {totalTraffic}
                            </strong>
                          </p>
                        </div>
                      </div>

                      {/* Classic Apple iOS period switcher */}
                      <div className="inline-flex p-1 rounded-[11px] bg-[#E5E5EA]/80 self-start">
                        {(
                          [
                            { id: "today", label: "Сегодня" },
                            { id: "7d", label: "7 дней" },
                            { id: "30d", label: "30 дней" },
                            { id: "all", label: "Всё время" },
                          ] as const
                        ).map((p) => (
                          <button
                            key={p.id}
                            type="button"
                            onClick={() => setVisitPeriod(p.id)}
                            className={`px-2.5 py-1 rounded-[8px] text-xs font-semibold transition ${
                              visitPeriod === p.id
                                ? "bg-white text-tiyin-ink shadow-sm"
                                : "text-tiyin-muted hover:text-tiyin-ink"
                            }`}
                          >
                            {p.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    {trackingLoading ? (
                      <div className="py-6 text-center text-xs text-tiyin-muted">
                        Обновляем статистику переходов...
                      </div>
                    ) : trackingFailed ? <p role="alert">Не удалось обновить статистику.</p> : (
                      <div className="space-y-3">
                        {allSources.map((src) => {
                          const pct =
                            totalTraffic > 0
                              ? Math.round((src.count / totalTraffic) * 100)
                              : 0;
                          return (
                            <div
                              key={src.key}
                              className="p-3.5 rounded-[14px] bg-tiyin-bg border border-[#E5E5EA]/70 space-y-2"
                            >
                              <div className="flex items-center justify-between gap-3">
                                <div className="min-w-0">
                                  <div className="text-sm font-semibold text-tiyin-ink truncate">
                                    {src.label}
                                  </div>
                                  <div className="text-[11px] text-tiyin-muted truncate">
                                    {src.subtitle}
                                  </div>
                                </div>
                                <div className="text-right shrink-0">
                                  <div className="text-sm font-bold text-tiyin-ink tiyin-price">
                                    {src.count}{" "}
                                    <span className="text-xs font-medium text-tiyin-muted">
                                      перех.
                                    </span>
                                  </div>
                                  <div className="text-[11px] font-semibold text-[#0071E3] tiyin-price">
                                    {pct}%
                                  </div>
                                </div>
                              </div>

                              <div className="h-1.5 w-full rounded-full bg-[#E5E5EA] overflow-hidden">
                                <div
                                  className="h-full rounded-full bg-tiyin-blue transition-all duration-300"
                                  style={{ width: `${pct}%` }}
                                />
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
              );
            })()}
      </main>

      {/* RECEIPT PREVIEW MODAL */}
      {previewReceiptOrder && previewReceiptOrder.receipt_url && (
        <Sheet title="Просмотр чека" close={() => setPreviewReceiptOrder(null)}>
          <div className="flex flex-col min-h-0">
            <div className="pl-5 pr-16 pb-3 shrink-0">
              <div>
                <div className="font-bold text-base text-neutral-950">
                  Чек Kaspi — {previewReceiptOrder.order_code}
                </div>
                <div className="text-xs text-slate-500">
                  {previewReceiptOrder.client_name} • {previewReceiptOrder.client_phone} •{" "}
                  <strong>{formatKZT(previewReceiptOrder.total_price)}</strong>
                </div>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-4 bg-slate-50 flex items-center justify-center">
              {previewReceiptOrder.receipt_url.toLowerCase().includes(".pdf") ? (
                <div className="text-center space-y-3 py-8">
                  <FileText className="w-12 h-12 text-red-500 mx-auto" />
                  <div className="text-sm font-semibold text-neutral-900">
                    Чек загружен в формате PDF
                  </div>
                  <a
                    href={previewReceiptOrder.receipt_url}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-neutral-950 text-white text-xs font-semibold hover:bg-neutral-800 transition"
                  >
                    <ExternalLink className="w-4 h-4" />
                    Открыть PDF-чек
                  </a>
                </div>
              ) : (
                <img
                  src={previewReceiptOrder.receipt_url}
                  alt={`Чек ${previewReceiptOrder.order_code}`}
                  className="max-h-[60vh] w-auto rounded-2xl border border-slate-200 shadow-sm object-contain"
                />
              )}
            </div>

            <div className="p-4 border-t border-slate-200 bg-white flex flex-wrap items-center justify-between gap-2 shrink-0">
              <a
                href={previewReceiptOrder.receipt_url}
                target="_blank"
                rel="noreferrer"
                download
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-neutral-900 text-xs font-semibold transition"
              >
                <Download className="w-4 h-4" />
                Сохранить чек
              </a>

              {previewReceiptOrder.payment_status !== "paid" ? (
                <button
                  type="button"
                  onClick={() =>
                    updateOrderPaymentStatus(previewReceiptOrder.id, "paid")
                  }
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold transition shadow-sm"
                >
                  <Check className="w-4 h-4" />
                  Подтвердить оплату
                </button>
              ) : (
                <span className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-50 text-emerald-700 text-xs font-semibold">
                  <CheckCircle2 className="w-4 h-4" />
                  Оплата подтверждена
                </span>
              )}
            </div>
          </div>
        </Sheet>
      )}

      {/* CREATE INVOICE / PAYMENT LINK MODAL */}
      {invoiceModalOpen && (
        <Sheet title="Счёт на оплату" close={() => setInvoiceModalOpen(false)} busy={creatingInvoice}>
          <div className="overflow-y-auto">
            <div className="pl-5 pr-16 pb-3 shrink-0">
              <div>
                <div className="font-bold text-base text-tiyin-ink">
                  Счёт на оплату по ссылке
                </div>
                <div className="text-xs text-tiyin-muted">
                  Счёт сразу появится в «Заказах» с пометкой «Счёт»
                </div>
              </div>
            </div>

            {createdInvoiceResult ? (
              <div className="p-5 space-y-4">
                <div className="p-4 rounded-[18px] bg-tiyin-bg border border-[#E5E5EA] space-y-1.5">
                  <div className="flex items-center justify-between text-xs text-tiyin-muted">
                    <span>Счёт {createdInvoiceResult.code}</span>
                    <span className="font-semibold text-[#248A3D]">Готов к отправке</span>
                  </div>
                  <div className="text-sm font-semibold text-tiyin-ink">
                    {createdInvoiceResult.title}
                  </div>
                  <div className="text-2xl font-bold text-tiyin-ink tiyin-price">
                    {formatKZT(createdInvoiceResult.amount)}
                  </div>
                </div>

                <div>
                  <label className="text-[11px] font-medium text-tiyin-muted block mb-1">
                    Персональная ссылка для клиента
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      readOnly
                      value={`${origin}/pay/${createdInvoiceResult.code}`}
                      className="flex-1 px-3 py-2.5 rounded-[12px] bg-tiyin-bg border border-[#E5E5EA] text-xs text-tiyin-ink"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard.writeText(
                          `${origin}/pay/${createdInvoiceResult.code}`
                        );
                        setCopiedInvoiceCode(createdInvoiceResult.code);
                        setTimeout(() => setCopiedInvoiceCode(null), 2000);
                      }}
                      className="px-3.5 py-2.5 rounded-[12px] bg-[#1D1D1F] text-white text-xs font-semibold shrink-0"
                    >
                      {copiedInvoiceCode === createdInvoiceResult.code
                        ? "Скопировано"
                        : "Копировать"}
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2 pt-1">
                  <a
                    href={`https://wa.me/?text=${encodeURIComponent(
                      `Счёт на оплату от ${business.name}: ${createdInvoiceResult.title} — ${formatKZT(
                        createdInvoiceResult.amount
                      )}. Оплатить онлайн: ${origin}/pay/${createdInvoiceResult.code}`
                    )}`}
                    target="_blank"
                    rel="noreferrer"
                    className="py-2.5 px-3 rounded-[12px] bg-[#25D366] hover:bg-[#20BD5A] text-white text-xs font-semibold text-center"
                  >
                    Отправить в WhatsApp
                  </a>
                  <button
                    type="button"
                    onClick={() => setCreatedInvoiceResult(null)}
                    className="py-2.5 px-3 rounded-[12px] bg-tiyin-bg hover:bg-[#EBEBF0] text-tiyin-ink text-xs font-semibold"
                  >
                    Создать ещё счёт
                  </button>
                </div>
              </div>
            ) : (
              <form onSubmit={handleCreateInvoice} className="p-5 space-y-4">
                {!hasPaymentConfigured && (
                  <div className="p-3 rounded-[14px] bg-amber-50 border border-amber-200 text-xs text-amber-950">
                    Подключите Kaspi Pay, Halyk ePay или Freedom Pay в разделе «Настройки → Подключение оплаты», чтобы клиент смог оплатить счёт.
                  </div>
                )}

                <div>
                  <label className="text-xs font-semibold text-tiyin-ink block mb-1.5">
                    За что оплата
                  </label>
                  <input
                    type="text"
                    value={newInvoiceTitle}
                    onChange={(e) => setNewInvoiceTitle(e.target.value)}
                    placeholder="Например: Пицца Пепперони или Замена масла"
                    maxLength={140}
                    className="w-full px-3.5 py-2.5 rounded-[12px] bg-tiyin-bg border border-[#E5E5EA] text-sm text-tiyin-ink focus:outline-none focus:bg-white focus:border-[#0071E3]"
                  />

                  {products.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 mt-2">
                      {products.slice(0, 4).map((p) => (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => {
                            setNewInvoiceTitle(p.name);
                            setNewInvoiceAmount(String(p.price));
                          }}
                          className="px-2.5 py-1 rounded-full bg-tiyin-bg hover:bg-[#EBEBF0] border border-[#E5E5EA] text-[11px] font-medium text-tiyin-ink truncate max-w-[190px]"
                        >
                          {p.name} · {formatKZT(p.price)}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                <div>
                  <label className="text-xs font-semibold text-tiyin-ink block mb-1.5">
                    Сумма к оплате (₸)
                  </label>
                  <input
                    type="number"
                    min={100}
                    step={1}
                    value={newInvoiceAmount}
                    onChange={(e) => setNewInvoiceAmount(e.target.value)}
                    placeholder="15000"
                    className="w-full px-3.5 py-2.5 rounded-[12px] bg-tiyin-bg border border-[#E5E5EA] text-base font-bold text-tiyin-ink focus:outline-none focus:bg-white focus:border-[#0071E3]"
                  />
                </div>

                <label className="p-3 rounded-[13px] bg-tiyin-bg border border-[#E5E5EA]/80 flex items-center justify-between gap-3 cursor-pointer">
                  <div>
                    <div className="text-xs font-semibold text-tiyin-ink">
                      Запросить адрес доставки у клиента
                    </div>
                    <div className="text-[11px] text-tiyin-muted">
                      Стоимость:{" "}
                      <strong className="text-tiyin-ink">
                        {evaluateClientDelivery(
                          { ...business, delivery_enabled: true },
                          Math.round(Number(newInvoiceAmount || 0))
                        ).shortBadge || "Бесплатно"}
                      </strong>
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={newInvoiceDelivery}
                    onChange={(e) => setNewInvoiceDelivery(e.target.checked)}
                    className="w-4 h-4 accent-[#0071E3]"
                  />
                </label>

                <div>
                  <label className="text-xs font-medium text-tiyin-muted block mb-1">
                    Комментарий (необязательно)
                  </label>
                  <input
                    type="text"
                    value={newInvoiceComment}
                    onChange={(e) => setNewInvoiceComment(e.target.value)}
                    placeholder="Например: Заказ из WhatsApp"
                    maxLength={250}
                    className="w-full px-3.5 py-2 rounded-[12px] bg-tiyin-bg border border-[#E5E5EA] text-xs text-tiyin-ink focus:outline-none focus:bg-white focus:border-[#0071E3]"
                  />
                </div>

                {invoiceFormError && (
                  <div className="text-xs text-[#FF3B30] font-medium">
                    {invoiceFormError}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={creatingInvoice}
                  className="tb-primary w-full disabled:opacity-50"
                >
                  {creatingInvoice ? "Создаём ссылку..." : "Сформировать ссылку на оплату"}
                </button>
              </form>
            )}
          </div>
        </Sheet>
      )}

      {/* CLIENT BONUS HISTORY & MANUAL ADJUSTMENT MODAL */}
      {bonusModalClient && (
        <Sheet title="Бонусный счёт клиента" close={() => setBonusModalClient(null)} busy={bonusModalSaving}>
          <div className="overflow-y-auto p-4 space-y-4">
            <div className="pl-5 pr-16 pb-3 shrink-0">
              <div>
                <div className="text-xs font-semibold text-tiyin-muted">
                  Бонусный счёт клиента
                </div>
                <div className="text-lg font-bold text-tiyin-ink mt-0.5">
                  {bonusModalClient.name} • {bonusModalClient.phone}
                </div>
                <div className="inline-flex items-center gap-1.5 mt-1.5 px-3 py-1 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 text-sm font-extrabold">
                  <Gift className="w-4 h-4" />
                  Баланс: {formatKZT(Number(bonusModalClient.bonus_balance || 0))}
                </div>
              </div>
            </div>

            {!preview && accessToken && bonusModalClient.id && !bonusModalClient.user_id && <CatalogSettings key={bonusModalClient.id} token={accessToken} shop={business.id} client={bonusModalClient.id} />}
            <form
              onSubmit={handleSubmitManualBonus}
              className="rounded-2xl bg-tiyin-bg border border-[#E5E5EA] p-3.5 space-y-3"
            >
              <div className="text-xs font-bold text-tiyin-ink">
                Ручное начисление или списание (на кассе / подарок)
              </div>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setBonusModalMode("add")}
                  className={`py-2 px-3 rounded-xl text-xs font-bold border transition ${
                    bonusModalMode === "add"
                      ? "bg-emerald-600 text-white border-emerald-600"
                      : "bg-white text-neutral-800 border-slate-200"
                  }`}
                >
                  + Начислить
                </button>
                <button
                  type="button"
                  onClick={() => setBonusModalMode("deduct")}
                  className={`py-2 px-3 rounded-xl text-xs font-bold border transition ${
                    bonusModalMode === "deduct"
                      ? "bg-red-600 text-white border-red-600"
                      : "bg-white text-neutral-800 border-slate-200"
                  }`}
                >
                  − Списать
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-[120px_1fr] gap-2">
                <input
                  type="number"
                  min={1}
                  step={1}
                  value={bonusModalAmount}
                  onChange={(e) => setBonusModalAmount(e.target.value)}
                  placeholder="Сумма ₸"
                  className="px-3 py-2 rounded-xl bg-white border border-slate-200 text-sm font-bold text-tiyin-ink focus:outline-none focus:border-[#0071E3]"
                />
                <input
                  type="text"
                  value={bonusModalNote}
                  onChange={(e) => setBonusModalNote(e.target.value)}
                  placeholder="Комментарий (напр. Покупка на кассе)"
                  maxLength={120}
                  className="px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs text-tiyin-ink focus:outline-none focus:border-[#0071E3]"
                />
              </div>

              <button
                type="submit"
                disabled={bonusModalSaving}
                className="tb-primary w-full disabled:opacity-50"
              >
                {bonusModalSaving
                  ? "Выполняем..."
                  : bonusModalMode === "add"
                  ? `Начислить +${formatKZT(Number(bonusModalAmount || 0))}`
                  : `Списать −${formatKZT(Number(bonusModalAmount || 0))}`}
              </button>
            </form>

            <div className="space-y-2">
              <div className="text-xs font-bold text-tiyin-ink">
                История начислений и списаний
              </div>
              {bonusModalLoading ? (
                <div className="text-xs text-slate-400 py-4 text-center">
                  Загружаем историю...
                </div>
              ) : bonusModalTransactions.length === 0 ? (
                <div className="text-xs text-slate-500 bg-slate-50 border border-dashed border-slate-200 rounded-2xl p-4 text-center">
                  Операций по бонусам пока не было.
                </div>
              ) : (
                <div className="divide-y divide-slate-100 border border-slate-200/80 rounded-2xl overflow-hidden">
                  {bonusModalTransactions.map((tx) => {
                    const isPositive = Number(tx.amount) >= 0;
                    return (
                      <div
                        key={tx.id}
                        className="px-3.5 py-2.5 bg-white flex items-center justify-between gap-2 text-xs"
                      >
                        <div className="min-w-0">
                          <div className="font-semibold text-neutral-900 truncate">
                            {tx.note || (isPositive ? "Начисление" : "Списание")}
                          </div>
                          <div className="text-[11px] text-slate-400">
                            {formatDate(tx.created_at)} • Остаток: {formatKZT(tx.balance_after)}
                          </div>
                        </div>
                        <span
                          className={`font-extrabold shrink-0 ${
                            isPositive ? "text-emerald-600" : "text-red-600"
                          }`}
                        >
                          {isPositive ? `+${formatKZT(tx.amount)}` : `−${formatKZT(Math.abs(tx.amount))}`}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </Sheet>
      )}

      <Navigation items={navItems} current={selectedTab} label="Разделы кабинета"
        className="tb-nav md:hidden" onSelect={handleSelectMainTab} />
    </div>
  );
}
