"use client";
import { getSupabaseClient } from "@/lib/supabaseClient";
import { Loading } from "@/components/ui/Loading";

import { storefrontPhoneKey } from "@/lib/storefrontPwa";
import { useState, useEffect, useCallback } from "react";
import { useParams, useSearchParams } from "next/navigation";
import {
  CheckCircle2,
  Clock,
  CreditCard,
  ExternalLink,
  FileText,
  MapPin,
  Phone,
  ShieldCheck,
  Upload,
  AlertCircle,
  Truck,
  Store,
} from "lucide-react";
import { LiveTrackingEmbed } from "@/components/LiveTrackingEmbed";
import { LiveTrackingView } from "@/components/LiveTrackingView";

interface InvoiceData {
  id: string;
  code: string;
  title: string;
  amount: number;
  comment: string;
  clientPhone: string;
  paymentProvider: string;
  paymentStatus: string;
  receiptUrl: string;
  orderId: string;
  deliveryMethod: string;
  deliveryFee: number;
  deliveryAddress: string;
  bonusSpent?: number;
  bonusEarned?: number;
  createdAt: string;
  paidAt: string | null;
}

interface CashbackInfo {
  enabled: boolean;
  percent: number;
  maxRedeemPercent: number;
  welcomeBonus: number;
  clientBalance: number;
}

interface InvoiceBusiness {
  id: string;
  name: string;
  slug: string;
  city: string;
  category: string;
  tagline: string;
  logoUrl: string;
  phone: string;
  whatsapp: string;
  telegram: string;
  instagram: string;
  address: string;
  address2gis: string;
  workingHours: string;
  kaspiPayLink: string;
  brandColor: string;
}

interface SlideConfig {
  showLogo: boolean;
  showAddress: boolean;
  showContacts: boolean;
  showClientPhone: boolean;
  deliveryEnabled: boolean;
  deliveryFee: number;
  deliveryIsFree: boolean;
  deliveryLabel: string;
}

interface AvailableMethods {
  kaspi: boolean;
  halyk: boolean;
  freedom: boolean;
}

function formatKZT(amount: number): string {
  return new Intl.NumberFormat("ru-RU").format(Math.round(amount || 0)) + " ₸";
}

function playPaymentAcceptedChime(): void {
  if (typeof window === "undefined") return;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    if (ctx.state === "suspended") {
      ctx.resume().catch(() => {});
    }
    const now = ctx.currentTime;
    [880, 1174.66, 1318.51].forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, now + idx * 0.11);
      gain.gain.setValueAtTime(0.0001, now + idx * 0.11);
      gain.gain.exponentialRampToValueAtTime(0.18, now + idx * 0.11 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.11 + 0.36);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.11);
      osc.stop(now + idx * 0.11 + 0.38);
    });
  } catch {
    // ignore
  }
}

function loadExternalScript(src: string): Promise<void> {
  return new Promise((resolve, reject) => {
    if (typeof document === "undefined") {
      reject(new Error("Browser only"));
      return;
    }
    const existing = document.querySelector(`script[src="${src}"]`);
    if (existing) {
      resolve();
      return;
    }
    const script = document.createElement("script");
    script.src = src;
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () =>
      reject(new Error("Не удалось загрузить платёжный виджет банка."));
    document.head.appendChild(script);
  });
}

async function buyerHeaders(): Promise<Record<string,string>> {
  const token = (await getSupabaseClient().auth.getSession()).data.session?.access_token;
  return token ? {Authorization:"Bearer "+token} : {};
}

export default function InvoicePaymentPage() {
  const params = useParams<{ code: string }>();
  const searchParams = useSearchParams();
  const rawCode = decodeURIComponent(params?.code || "").trim().toUpperCase();

  const [loading, setLoading] = useState(true);
  const [notFoundError, setNotFoundError] = useState("");
  const [invoice, setInvoice] = useState<InvoiceData | null>(null);
  const [business, setBusiness] = useState<InvoiceBusiness | null>(null);
  const [slideConfig, setSlideConfig] = useState<SlideConfig>({
    showLogo: true,
    showAddress: true,
    showContacts: true,
    showClientPhone: true,
    deliveryEnabled: false,
    deliveryFee: 0,
    deliveryIsFree: true,
    deliveryLabel: "Бесплатно",
  });
  const [methods, setMethods] = useState<AvailableMethods>({
    kaspi: false,
    halyk: false,
    freedom: false,
  });

  const [clientPhone, setClientPhone] = useState("");
  const [deliveryMethod, setDeliveryMethod] = useState<"Самовывоз" | "Доставка курьером">("Самовывоз");
  const [deliveryAddress, setDeliveryAddress] = useState("");
  const [payingProvider, setPayingProvider] = useState<string | null>(null);
  const [actionError, setActionError] = useState("");
  const [kaspiOpened, setKaspiOpened] = useState(false);
  const [activeTrackCode, setActiveTrackCode] = useState<string | null>(null);

  const [uploadingReceipt, setUploadingReceipt] = useState(false);
  const [receiptSuccessUrl, setReceiptSuccessUrl] = useState("");
  const [cashbackInfo, setCashbackInfo] = useState<CashbackInfo>({
    enabled: false,
    percent: 5,
    maxRedeemPercent: 50,
    welcomeBonus: 0,
    clientBalance: 0,
  });
  const [useBonus, setUseBonus] = useState(false);

  const paymentCallbackStatus = searchParams?.get("payment") || "";

  const loadInvoice = useCallback(async () => {
    if (!rawCode) {
      setNotFoundError("Счёт не найден");
      setLoading(false);
      return;
    }
    try {
      const res = await fetch(`/api/pay/${encodeURIComponent(rawCode)}`, {
        headers: await buyerHeaders(), cache: "no-store",
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        setNotFoundError(json.error || "Счёт не найден или удалён");
      } else {
        setInvoice(json.invoice);
        setBusiness(json.business);
        if (json.slideConfig) {
          setSlideConfig(json.slideConfig);
        }
        if (json.cashback) {
          setCashbackInfo(json.cashback);
        }
        setMethods(json.availableMethods || { kaspi: false, halyk: false, freedom: false });
        let savedPhone = "";
        if (json.business?.id) {
          try {
            savedPhone = window.localStorage.getItem(storefrontPhoneKey(json.business.id)) || "";
          } catch {
            // Payment can proceed without local storage.
          }
        }
        const resolvedPhone = json.invoice?.clientPhone || savedPhone;
        if (resolvedPhone) {
          setClientPhone((prev) => prev || resolvedPhone);
        }
        if (json.invoice?.deliveryMethod === "Доставка курьером") {
          setDeliveryMethod("Доставка курьером");
        }
        if (json.invoice?.deliveryAddress) {
          setDeliveryAddress((prev) => prev || json.invoice.deliveryAddress);
        }
        if (json.invoice?.receiptUrl) {
          setReceiptSuccessUrl(json.invoice.receiptUrl);
        }
      }
    } catch {
      setNotFoundError("Ошибка загрузки счёта. Проверьте интернет.");
    } finally {
      setLoading(false);
    }
  }, [rawCode]);

  useEffect(() => {
    loadInvoice();
  }, [loadInvoice]);

  const shouldPollStatus =
    Boolean(rawCode) &&
    Boolean(invoice) &&
    invoice?.paymentStatus !== "paid" &&
    (invoice?.paymentStatus === "pending_review" ||
      Boolean(receiptSuccessUrl) ||
      paymentCallbackStatus === "success");

  useEffect(() => {
    if (!shouldPollStatus || !rawCode) return;
    let active = true;

    const checkStatusSilently = async () => {
      try {
        const res = await fetch(`/api/pay/${encodeURIComponent(rawCode)}`, {
          headers: await buyerHeaders(), cache: "no-store",
        });
        const json = await res.json();
        if (!active || !res.ok || !json.ok || !json.invoice) return;

        setInvoice((prev) => {
          if (
            prev &&
            prev.paymentStatus !== "paid" &&
            json.invoice.paymentStatus === "paid"
          ) {
            playPaymentAcceptedChime();
            if (typeof navigator !== "undefined" && "vibrate" in navigator) {
              navigator.vibrate([120, 60, 120]);
            }
          }
          return json.invoice;
        });

        if (json.invoice.receiptUrl) {
          setReceiptSuccessUrl(json.invoice.receiptUrl);
        }
      } catch {
        // ignore transient network errors
      }
    };

    const intervalId = window.setInterval(checkStatusSilently, 3500);
    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        checkStatusSilently();
      }
    };
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      active = false;
      window.clearInterval(intervalId);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [shouldPollStatus, rawCode]);

  const activeDeliveryFee =
    slideConfig.deliveryEnabled && deliveryMethod === "Доставка курьером"
      ? Number(slideConfig.deliveryFee || 0)
      : 0;
  const subtotalBeforeBonus = (invoice?.amount || 0) + activeDeliveryFee;
  const alreadyAppliedBonus = Number(invoice?.bonusSpent || 0);
  const maxRedeemableBonus =
    cashbackInfo.enabled && alreadyAppliedBonus === 0
      ? Math.min(
          Math.max(0, cashbackInfo.clientBalance),
          Math.floor((subtotalBeforeBonus * cashbackInfo.maxRedeemPercent) / 100),
          subtotalBeforeBonus
        )
      : 0;
  const appliedBonusAmount =
    alreadyAppliedBonus > 0
      ? alreadyAppliedBonus
      : useBonus
      ? maxRedeemableBonus
      : 0;
  const grandTotal = Math.max(0, subtotalBeforeBonus - appliedBonusAmount);
  const expectedCashbackAmount = cashbackInfo.enabled
    ? Math.floor((grandTotal * cashbackInfo.percent) / 100)
    : 0;

  useEffect(() => {
    if (!cashbackInfo.enabled || !business?.id) return;
    const digits = clientPhone.replace(/\D/g, "");
    if (digits.length < 10) return;

    const timer = window.setTimeout(async () => {
      try {
        if (typeof window !== "undefined") {
          window.localStorage.setItem(storefrontPhoneKey(business.id), clientPhone.trim());
        }
        const res = await fetch(
          `/api/storefront/cashback?businessId=${encodeURIComponent(
            business.id
          )}&phone=${encodeURIComponent(clientPhone.trim())}`,
          { headers: await buyerHeaders(), cache: "no-store" }
        );
        const json = await res.json();
        if (res.ok && json.ok) {
          setCashbackInfo((prev) => ({
            ...prev,
            clientBalance: Number(json.bonusBalance || 0),
          }));
        }
      } catch {
        // ignore
      }
    }, 450);

    return () => window.clearTimeout(timer);
  }, [clientPhone, cashbackInfo.enabled, business?.id]);

  const handleStartPay = async (provider: "kaspi" | "halyk" | "freedom") => {
    if (!invoice || !business) return;
    if (
      slideConfig.deliveryEnabled &&
      deliveryMethod === "Доставка курьером" &&
      !deliveryAddress.trim()
    ) {
      setActionError("Укажите адрес доставки (улицу и номер дома).");
      return;
    }

    setPayingProvider(provider);
    setActionError("");

    try {
      const prepRes = await fetch(`/api/pay/${encodeURIComponent(invoice.code)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...await buyerHeaders() },
        body: JSON.stringify({
          provider,
          useBonus,
          clientPhone: clientPhone.trim(),
          deliveryMethod: slideConfig.deliveryEnabled ? deliveryMethod : "Счёт на оплату",
          deliveryAddress:
            slideConfig.deliveryEnabled && deliveryMethod === "Доставка курьером"
              ? deliveryAddress.trim()
              : "",
        }),
      });
      const prepJson = await prepRes.json();

      if (!prepRes.ok || !prepJson.ok) {
        setActionError(prepJson.error || "Не удалось подготовить оплату");
        setPayingProvider(null);
        return;
      }

      setInvoice((prev) =>
        prev
          ? {
              ...prev,
              orderId: prepJson.orderId || prev.orderId,
              paymentProvider: provider,
              deliveryMethod: slideConfig.deliveryEnabled ? deliveryMethod : prev.deliveryMethod,
              deliveryFee: activeDeliveryFee,
              deliveryAddress:
                slideConfig.deliveryEnabled && deliveryMethod === "Доставка курьером"
                  ? deliveryAddress.trim()
                  : "",
            }
          : prev
      );

      if (provider === "kaspi") {
        setKaspiOpened(true);
        setPayingProvider(null);
        if (prepJson.kaspiPayLink) {
          window.open(prepJson.kaspiPayLink, "_blank", "noopener,noreferrer");
        }
        return;
      }

      const initEndpoint =
        provider === "halyk"
          ? "/api/payments/halyk/init"
          : "/api/payments/freedom/init";

      const initRes = await fetch(initEndpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          orderId: prepJson.orderId,
          orderCode: prepJson.orderCode,
        }),
      });
      const initJson = await initRes.json();

      if (!initRes.ok || !initJson.ok) {
        setActionError(initJson.error || "Не удалось открыть окно оплаты банка");
        setPayingProvider(null);
        return;
      }

      if (provider === "freedom" && initJson.redirectUrl) {
        window.location.href = initJson.redirectUrl;
        return;
      }

      if (provider === "halyk" && initJson.scriptUrl && initJson.paymentObject) {
        await loadExternalScript(initJson.scriptUrl);
        const win = window as unknown as {
          halyk?: { pay?: (obj: unknown) => void };
        };
        if (win.halyk?.pay) {
          setPayingProvider(null);
          win.halyk.pay(initJson.paymentObject);
          return;
        }
        setActionError("Виджет Halyk ePay не загрузился. Обновите страницу.");
      }
    } catch {
      setActionError("Ошибка сети при переходе к оплате.");
    } finally {
      setPayingProvider(null);
    }
  };

  const handleReceiptUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !invoice || !business) return;

    if (
      slideConfig.deliveryEnabled &&
      deliveryMethod === "Доставка курьером" &&
      !deliveryAddress.trim()
    ) {
      setActionError("Сначала укажите адрес доставки, затем прикрепите чек.");
      e.target.value = "";
      return;
    }

    setUploadingReceipt(true);
    setActionError("");

    try {
      const prepRes = await fetch(`/api/pay/${encodeURIComponent(invoice.code)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...await buyerHeaders() },
        body: JSON.stringify({
          provider: "kaspi",
          useBonus,
          clientPhone: clientPhone.trim(),
          deliveryMethod: slideConfig.deliveryEnabled ? deliveryMethod : "Счёт на оплату",
          deliveryAddress:
            slideConfig.deliveryEnabled && deliveryMethod === "Доставка курьером"
              ? deliveryAddress.trim()
              : "",
        }),
      });
      const prepJson = await prepRes.json();
      const currentOrderId = prepJson.orderId || invoice.orderId;

      const fd = new FormData();
      fd.append("file", file);
      if (currentOrderId) fd.append("orderId", currentOrderId);
      fd.append("orderCode", invoice.code);
      fd.append("businessId", business.id);

      const res = await fetch("/api/orders/receipt", {
        method: "POST",
        body: fd,
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        setActionError(json.error || "Не удалось загрузить чек.");
      } else {
        setReceiptSuccessUrl(json.receiptUrl || "uploaded");
        setInvoice((prev) =>
          prev
            ? {
                ...prev,
                orderId: currentOrderId || prev.orderId,
                paymentStatus: "pending_review",
                receiptUrl: json.receiptUrl || prev.receiptUrl,
              }
            : prev
        );
      }
    } catch {
      setActionError("Ошибка сети при отправке чека.");
    } finally {
      setUploadingReceipt(false);
      e.target.value = "";
    }
  };

  if (loading) {
    return <Loading label="Загружаем счёт на оплату…" />;
  }

  if (notFoundError || !invoice || !business) {
    return (
      <div className="min-h-dvh bg-tiyin-bg flex items-center justify-center p-4">
        <div className="max-w-sm w-full ui-panel p-6 text-center space-y-2.5 shadow-[0_1px_2px_rgba(0,0,0,0.03)]">
          <div className="w-11 h-11 rounded-full bg-[#FF3B30]/10 text-[#FF3B30] flex items-center justify-center mx-auto">
            <AlertCircle className="w-5 h-5" />
          </div>
          <div className="text-base font-bold text-tiyin-ink">
            {notFoundError || "Счёт не найден"}
          </div>
          <p className="text-xs text-tiyin-muted leading-relaxed">
            Возможно, ссылка устарела или продавец отменил этот счёт. Запросите новую ссылку у продавца.
          </p>
        </div>
      </div>
    );
  }

  const isPaid = invoice.paymentStatus === "paid";
  const isPendingReview = invoice.paymentStatus === "pending_review" || Boolean(receiptSuccessUrl);
  const hasAnyMethod = methods.kaspi || methods.halyk || methods.freedom;
  const waDigits = (business.whatsapp || "").replace(/\D/g, "");
  const showContactsBar =
    (slideConfig.showContacts && (waDigits || business.phone)) ||
    (slideConfig.showAddress && business.address);
  const resolvedDeliveryAddress = (invoice.deliveryAddress || deliveryAddress || "").trim();
  const hasDeliveryTracking =
    invoice.deliveryMethod === "Доставка курьером" ||
    deliveryMethod === "Доставка курьером" ||
    Boolean(resolvedDeliveryAddress);
  const trackingLookupCode = invoice.orderId || invoice.code;

  return (
    <div className="min-h-dvh bg-tiyin-bg text-tiyin-ink py-6 px-4 sm:py-10 flex flex-col items-center justify-between">
      <div className="ui-screen w-full max-w-[440px] space-y-3.5">
        {/* 1. COMPANY CARD */}
        <div className="ui-panel p-4 sm:p-5 shadow-[0_1px_2px_rgba(0,0,0,0.03)] space-y-3">
          <div className="flex items-center gap-3.5">
            {slideConfig.showLogo &&
              (business.logoUrl ? (
                <img
                  src={business.logoUrl}
                  alt={business.name}
                  className="w-12 h-12 rounded-[14px] object-cover border border-[#E5E5EA] shrink-0"
                />
              ) : (
                <div className="w-12 h-12 rounded-[14px] bg-[#1D1D1F] text-white font-bold text-lg flex items-center justify-center shrink-0">
                  {business.name.slice(0, 1).toUpperCase()}
                </div>
              ))}
            <div className="min-w-0 flex-1">
              <div className="font-bold text-[16px] text-tiyin-ink truncate leading-snug">
                {business.name}
              </div>
              <div className="text-xs text-tiyin-muted truncate">
                {[business.city, business.category].filter(Boolean).join(" · ")}
              </div>
              {business.workingHours && (
                <div className="text-[11px] text-tiyin-muted mt-0.5 flex items-center gap-1">
                  <Clock className="w-3 h-3 shrink-0" />
                  <span className="truncate">{business.workingHours}</span>
                </div>
              )}
            </div>
          </div>

          {showContactsBar && (
            <div className="pt-2.5 border-t border-[#E5E5EA]/70 flex flex-wrap items-center gap-2 text-xs">
              {slideConfig.showContacts && waDigits && (
                <a
                  href={`https://wa.me/${waDigits}`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-tiyin-bg hover:bg-[#EBEBF0] text-tiyin-ink font-medium transition"
                >
                  <span>WhatsApp</span>
                  <ExternalLink className="w-3 h-3 text-tiyin-muted" />
                </a>
              )}
              {slideConfig.showContacts && business.phone && (
                <a
                  href={`tel:${business.phone}`}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-tiyin-bg hover:bg-[#EBEBF0] text-tiyin-ink font-medium transition"
                >
                  <Phone className="w-3 h-3 text-tiyin-muted" />
                  <span>{business.phone}</span>
                </a>
              )}
              {slideConfig.showAddress && business.address && (
                <a
                  href={
                    business.address2gis ||
                    `https://2gis.kz/search/${encodeURIComponent(
                      `${business.city} ${business.address}`
                    )}`
                  }
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-tiyin-bg hover:bg-[#EBEBF0] text-tiyin-ink font-medium transition max-w-full"
                >
                  <MapPin className="w-3 h-3 text-tiyin-muted shrink-0" />
                  <span className="truncate">{business.address}</span>
                </a>
              )}
            </div>
          )}
        </div>

        {/* 2. INVOICE & PAYMENT CARD */}
        <div className="ui-panel p-5 sm:p-6 shadow-[0_1px_2px_rgba(0,0,0,0.03)] space-y-5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-tiyin-muted">
              Счёт {invoice.code}
            </span>
            {isPaid ? (
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#34C759]/12 text-[#248A3D] text-xs font-semibold">
                <CheckCircle2 className="w-3.5 h-3.5" />
                Оплачено
              </span>
            ) : isPendingReview ? (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#0071E3]/10 text-[#0071E3] text-xs font-semibold">
                <span className="w-3 h-3 rounded-full border-2 border-[#0071E3]/30 border-t-[#0071E3] animate-spin" />
                В обработке
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-tiyin-bg text-tiyin-ink text-xs font-semibold">
                К оплате
              </span>
            )}
          </div>

          <div className="space-y-1.5">
            <div className="text-[15px] font-semibold text-tiyin-ink leading-snug">
              {invoice.title}
            </div>
            {invoice.comment && (
              <div className="text-xs text-tiyin-muted leading-relaxed">
                {invoice.comment}
              </div>
            )}
            <div className="ui-amount tiyin-price">
              {formatKZT(
                isPaid
                  ? Math.max(
                      0,
                      invoice.amount +
                        Number(invoice.deliveryFee || 0) -
                        Number(invoice.bonusSpent || 0)
                    )
                  : grandTotal
              )}
            </div>
            {!isPaid && (activeDeliveryFee > 0 || appliedBonusAmount > 0) && (
              <div className="text-xs text-tiyin-muted pt-1 space-y-0.5">
                <div>
                  Сумма: {formatKZT(invoice.amount)}
                  {activeDeliveryFee > 0 ? ` + доставка ${formatKZT(activeDeliveryFee)}` : ""}
                </div>
                {appliedBonusAmount > 0 && (
                  <div className="text-[#248A3D] font-semibold">
                    Скидка бонусами: −{formatKZT(appliedBonusAmount)}
                  </div>
                )}
              </div>
            )}
            {!isPaid && cashbackInfo.enabled && expectedCashbackAmount > 0 && (
              <div className="inline-flex items-center gap-1.5 mt-2 px-2.5 py-1 rounded-full bg-[#34C759]/12 text-[#248A3D] text-[11px] font-semibold">
                <span>✨ После оплаты начислится +{formatKZT(expectedCashbackAmount)} кэшбэка ({cashbackInfo.percent}%)</span>
              </div>
            )}
          </div>

          {paymentCallbackStatus === "failed" && !isPaid && (
            <div className="p-3 rounded-[14px] bg-[#FF3B30]/10 text-[#FF3B30] text-xs font-medium">
              Проверьте статус счёта перед повторной попыткой оплаты.
            </div>
          )}

          {actionError && (
            <div className="p-3 rounded-[14px] bg-[#FF3B30]/10 text-[#FF3B30] text-xs font-medium">
              {actionError}
            </div>
          )}

          {isPaid ? (
            <div className="space-y-3.5">
              <div className="p-5 rounded-[18px] bg-[#34C759]/[0.08] border border-[#34C759]/25 space-y-2 text-center">
                <div className="w-11 h-11 rounded-full bg-[#34C759] text-white flex items-center justify-center mx-auto shadow-sm">
                  <CheckCircle2 className="w-6 h-6" />
                </div>
                <div className="text-base font-bold text-tiyin-ink">
                  Оплата подтверждена · Заказ принят
                </div>
                <p className="text-xs text-[#424245] leading-relaxed">
                  Спасибо! Продавец подтвердил оплату счёта {invoice.code} и уже принял заказ в работу.
                </p>
                {Number(invoice.bonusEarned || 0) > 0 && (
                  <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#34C759]/15 text-[#248A3D] text-xs font-bold">
                    🎁 Начислено +{formatKZT(Number(invoice.bonusEarned))} кэшбэка
                  </div>
                )}
              </div>

              {hasDeliveryTracking && trackingLookupCode && (
                <LiveTrackingEmbed
                  trackCode={trackingLookupCode}
                  shop={business?.slug || ""}
                  fallbackAddress={resolvedDeliveryAddress}
                  brandColor={business.brandColor || "#0071E3"}
                  onOpenFullTracking={(c) => setActiveTrackCode(c)}
                />
              )}
            </div>
          ) : isPendingReview ? (
            <div className="space-y-3.5">
              <div className="p-5 rounded-[18px] bg-tiyin-bg border border-[#E5E5EA] space-y-3 text-center">
                <div className="relative w-12 h-12 mx-auto flex items-center justify-center">
                  <span className="w-12 h-12 rounded-full border-[3px] border-[#0071E3]/20 border-t-[#0071E3] animate-spin" />
                </div>

                <div className="space-y-1">
                  <div className="text-[15px] font-bold text-tiyin-ink">
                    В обработке — проверяем чек
                  </div>
                  <p className="text-xs text-tiyin-muted leading-relaxed">
                    Чек отправлен продавцу. Не закрывайте страницу — статус обновится автоматически, как только продавец подтвердит оплату.
                  </p>
                </div>

                <div className="pt-1 flex items-center justify-center gap-3 text-xs">
                  {receiptSuccessUrl && receiptSuccessUrl.startsWith("http") && (
                    <a
                      href={receiptSuccessUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 font-semibold text-[#0071E3] hover:underline"
                    >
                      <FileText className="w-3.5 h-3.5" />
                      <span>Открыть чек</span>
                    </a>
                  )}
                  <label className="font-medium text-tiyin-muted hover:text-tiyin-ink underline cursor-pointer">
                    {uploadingReceipt ? "Загружаем..." : "Заменить файл чека"}
                    <input
                      type="file"
                      accept="image/*,application/pdf"
                      disabled={uploadingReceipt}
                      onChange={handleReceiptUpload}
                      className="hidden"
                    />
                  </label>
                </div>
              </div>

              {hasDeliveryTracking && trackingLookupCode && (
                <LiveTrackingEmbed
                  trackCode={trackingLookupCode}
                  shop={business?.slug || ""}
                  fallbackAddress={resolvedDeliveryAddress}
                  brandColor={business.brandColor || "#0071E3"}
                  onOpenFullTracking={(c) => setActiveTrackCode(c)}
                />
              )}
            </div>
          ) : (
            <>
              {/* DELIVERY SELECTOR & ADDRESS (if enabled by business) */}
              {slideConfig.deliveryEnabled && (
                <div className="pt-3 border-t border-[#E5E5EA]/70 space-y-2.5">
                  <div className="text-xs font-semibold text-tiyin-ink">
                    Способ получения
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setDeliveryMethod("Самовывоз");
                        if (actionError) setActionError("");
                      }}
                      className={`p-2.5 rounded-[12px] border text-left transition flex items-center gap-2 ${
                        deliveryMethod === "Самовывоз"
                          ? "bg-[#1D1D1F] text-white border-[#1D1D1F]"
                          : "bg-tiyin-bg text-tiyin-ink border-[#E5E5EA]"
                      }`}
                    >
                      <Store className="w-4 h-4 shrink-0" />
                      <div className="min-w-0">
                        <div className="text-xs font-semibold truncate">Самовывоз</div>
                        <div
                          className={`text-[10px] ${
                            deliveryMethod === "Самовывоз" ? "text-white/70" : "text-tiyin-muted"
                          }`}
                        >
                          0 ₸
                        </div>
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setDeliveryMethod("Доставка курьером");
                        if (actionError) setActionError("");
                      }}
                      className={`p-2.5 rounded-[12px] border text-left transition flex items-center gap-2 ${
                        deliveryMethod === "Доставка курьером"
                          ? "bg-[#1D1D1F] text-white border-[#1D1D1F]"
                          : "bg-tiyin-bg text-tiyin-ink border-[#E5E5EA]"
                      }`}
                    >
                      <Truck className="w-4 h-4 shrink-0" />
                      <div className="min-w-0">
                        <div className="text-xs font-semibold truncate">Доставка</div>
                        <div
                          className={`text-[10px] ${
                            deliveryMethod === "Доставка курьером"
                              ? "text-white/70"
                              : "text-tiyin-muted"
                          }`}
                        >
                          {slideConfig.deliveryIsFree
                            ? "Бесплатно"
                            : `+${formatKZT(slideConfig.deliveryFee)}`}
                        </div>
                      </div>
                    </button>
                  </div>

                  {deliveryMethod === "Доставка курьером" && (
                    <div>
                      <label className="text-[11px] font-medium text-tiyin-muted block mb-1">
                        Куда привезти заказ (адрес доставки)
                      </label>
                      <input
                        type="text"
                        value={deliveryAddress}
                        onChange={(e) => {
                          setDeliveryAddress(e.target.value);
                          if (actionError) setActionError("");
                        }}
                        placeholder="Улица, дом, подъезд, квартира"
                        className="w-full h-10 px-3 rounded-[11px] bg-tiyin-bg border border-[#E5E5EA] text-sm text-tiyin-ink placeholder:text-[#86868B]/70 focus:outline-none focus:bg-white focus:border-[#0071E3] transition"
                      />
                    </div>
                  )}
                </div>
              )}

              {/* COMPACT PHONE FIELD */}
              {(slideConfig.showClientPhone || cashbackInfo.enabled) && (
                <div className="pt-3 border-t border-[#E5E5EA]/70 space-y-1.5">
                  <div className="flex items-center justify-between">
                    <label className="text-[11px] font-medium text-tiyin-muted">
                      {cashbackInfo.enabled
                        ? "Ваш телефон (для бонусов и кэшбэка)"
                        : "Ваш телефон (необязательно)"}
                    </label>
                    <span className="text-[10px] text-tiyin-muted">
                      {cashbackInfo.enabled ? `кэшбэк ${cashbackInfo.percent}%` : "для квитанции"}
                    </span>
                  </div>
                  <input
                    type="tel"
                    value={clientPhone}
                    onChange={(e) => {
                      setClientPhone(e.target.value);
                      setUseBonus(false);
                    }}
                    placeholder="+7 7XX XXX XX XX"
                    className="w-full h-10 px-3 rounded-[11px] bg-tiyin-bg border border-[#E5E5EA] text-sm text-tiyin-ink placeholder:text-[#86868B]/70 focus:outline-none focus:bg-white focus:border-[#0071E3] transition"
                  />
                  {cashbackInfo.enabled && (
                    <div className="text-[11px]">
                      {cashbackInfo.clientBalance > 0 ? (
                        <span className="font-bold text-[#248A3D]">
                          🎁 Найдено бонусов на этом номере: {formatKZT(cashbackInfo.clientBalance)}
                        </span>
                      ) : clientPhone.replace(/\D/g, "").length >= 10 ? (
                        <span className="text-tiyin-muted">
                          Бонусы за этот счёт начислятся на номер {clientPhone.trim()}
                        </span>
                      ) : (
                        <span className="text-tiyin-muted">
                          Введите номер телефона, чтобы проверить и списать накопленные бонусы
                        </span>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* CASHBACK REDEMPTION TOGGLE */}
              {cashbackInfo.enabled && maxRedeemableBonus > 0 && (
                <div className="p-3.5 rounded-[15px] bg-[#34C759]/[0.08] border border-[#34C759]/25 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-tiyin-ink">
                      🎁 Списать бонусы (доступно {formatKZT(cashbackInfo.clientBalance)})
                    </div>
                    <div className="text-[11px] text-[#424245] mt-0.5">
                      Можно оплатить до {cashbackInfo.maxRedeemPercent}% от суммы (−{formatKZT(maxRedeemableBonus)})
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={useBonus}
                    onChange={(e) => setUseBonus(e.target.checked)}
                    className="w-5 h-5 accent-[#34C759] shrink-0 cursor-pointer"
                  />
                </div>
              )}

              {/* PAYMENT METHODS */}
              <div className="space-y-2.5">
                <div className="text-xs font-semibold text-tiyin-ink">
                  Выберите способ оплаты
                </div>

                {!hasAnyMethod && (
                  <div className="p-3.5 rounded-[14px] bg-tiyin-bg text-xs text-tiyin-muted">
                    Продавец пока не включил способы оплаты для счёта. Свяжитесь с магазином по контактам выше.
                  </div>
                )}

                {methods.halyk && (
                  <button
                    type="button"
                    disabled={payingProvider !== null}
                    onClick={() => handleStartPay("halyk")}
                    className="w-full p-3.5 rounded-[16px] bg-[#1D1D1F] hover:bg-[#2C2C2E] text-white flex items-center justify-between gap-3 transition disabled:opacity-50"
                  >
                    <div className="flex items-center gap-3 text-left">
                      <span className="w-9 h-9 rounded-[10px] bg-[#00805F] text-white font-bold text-sm flex items-center justify-center shrink-0">
                        H
                      </span>
                      <div>
                        <div className="text-sm font-semibold leading-tight">
                          {payingProvider === "halyk"
                            ? "Открываем Halyk ePay..."
                            : "Карта, Apple Pay или Google Pay"}
                        </div>
                        <div className="text-[11px] text-white/65 mt-0.5">
                          Мгновенная онлайн-оплата · Halyk ePay
                        </div>
                      </div>
                    </div>
                    <CreditCard className="w-4 h-4 text-white/70 shrink-0" />
                  </button>
                )}

                {methods.freedom && (
                  <button
                    type="button"
                    disabled={payingProvider !== null}
                    onClick={() => handleStartPay("freedom")}
                    className="w-full p-3.5 rounded-[16px] bg-[#1D1D1F] hover:bg-[#2C2C2E] text-white flex items-center justify-between gap-3 transition disabled:opacity-50"
                  >
                    <div className="flex items-center gap-3 text-left">
                      <span className="w-9 h-9 rounded-[10px] bg-[#00B140] text-white font-bold text-sm flex items-center justify-center shrink-0">
                        F
                      </span>
                      <div>
                        <div className="text-sm font-semibold leading-tight">
                          {payingProvider === "freedom"
                            ? "Переходим к оплате..."
                            : "Карта, Apple Pay или Google Pay"}
                        </div>
                        <div className="text-[11px] text-white/65 mt-0.5">
                          Мгновенная онлайн-оплата · Freedom Pay
                        </div>
                      </div>
                    </div>
                    <CreditCard className="w-4 h-4 text-white/70 shrink-0" />
                  </button>
                )}

                {methods.kaspi && (
                  <div className="rounded-[16px] border border-[#E5E5EA] bg-[#FBFBFD] p-3.5 space-y-3">
                    <button
                      type="button"
                      disabled={payingProvider !== null}
                      onClick={() => handleStartPay("kaspi")}
                      className="w-full py-3 px-4 rounded-[12px] bg-[#F14635] hover:bg-[#D93829] text-white font-semibold text-sm flex items-center justify-center gap-2 transition disabled:opacity-50"
                    >
                      <span>
                        {payingProvider === "kaspi"
                          ? "Открываем Kaspi..."
                          : "Оплатить через Kaspi Pay"}
                      </span>
                      <ExternalLink className="w-4 h-4" />
                    </button>

                    <div className="space-y-2">
                      <div className="text-[11px] text-tiyin-muted leading-relaxed">
                        {kaspiOpened
                          ? "После оплаты в приложении Kaspi прикрепите чек ниже — продавец сразу получит его в Telegram:"
                          : "После перевода по кнопке выше прикрепите чек Kaspi (фото или PDF):"}
                      </div>

                      {receiptSuccessUrl ? (
                        <div className="p-2.5 rounded-[11px] bg-[#34C759]/12 text-[#248A3D] text-xs font-semibold flex items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1.5">
                            <FileText className="w-4 h-4 shrink-0" />
                            Чек отправлен продавцу
                          </span>
                          <label className="text-[11px] underline cursor-pointer">
                            Заменить
                            <input
                              type="file"
                              accept="image/*,application/pdf"
                              onChange={handleReceiptUpload}
                              className="hidden"
                            />
                          </label>
                        </div>
                      ) : (
                        <label className="w-full py-2.5 px-3 rounded-[11px] bg-white hover:bg-tiyin-bg border border-dashed border-[#C7C7CC] text-xs font-semibold text-tiyin-ink flex items-center justify-center gap-2 cursor-pointer transition">
                          <Upload className="w-4 h-4 text-[#0071E3]" />
                          <span>
                            {uploadingReceipt
                              ? "Загружаем чек..."
                              : "Прикрепить чек Kaspi (фото / PDF)"}
                          </span>
                          <input
                            type="file"
                            accept="image/*,application/pdf"
                            disabled={uploadingReceipt}
                            onChange={handleReceiptUpload}
                            className="hidden"
                          />
                        </label>
                      )}
                    </div>
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </div>

      <div className="mt-6 flex items-center gap-1.5 text-[11px] text-tiyin-muted">
        <ShieldCheck className="w-3.5 h-3.5" />
        <span>Платёжная страница · TIYIN OS</span>
      </div>

      {activeTrackCode && (
        <LiveTrackingView
          code={activeTrackCode}
          shop={business?.slug || ""}
          onClose={() => setActiveTrackCode(null)}
        />
      )}
    </div>
  );
}
