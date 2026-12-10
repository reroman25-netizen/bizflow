"use client";

import { useState, useEffect, useCallback } from "react";
import Link from "next/link";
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
  ArrowUpRight,
  Bike,
  Smartphone,
} from "lucide-react";
import { Business, DeliveryPricingMode } from "@/lib/types";
import { evaluateClientDelivery } from "@/lib/deliveryPricing";
import {
  canActivateFreeProTrial,
  hasActiveProAccess,
  SAAS_PRO_MONTHLY_PRICE,
} from "@/lib/proPlan";
import { formatKZT } from "@/lib/format";
import { KZ_CITY_GEO_PRESETS, getCityGeoPreset } from "@/lib/kzGeo";

interface YandexDeliverySettingsProps {
  view?: "yandex" | "rates";
  accessToken: string;
  business: Business;
  onBusinessUpdate: (patch: Partial<Business>) => void;
  onNotice: (msg: string) => void;
  onActivateProTrial: () => Promise<void>;
  activatingPro: boolean;
}

export function YandexDeliverySettings({
  view,
  accessToken,
  business,
  onBusinessUpdate,
  onNotice,
  onActivateProTrial,
  activatingPro,
}: YandexDeliverySettingsProps) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [yandexExpanded, setYandexExpanded] = useState(Boolean(business.delivery_api_enabled));

  // Quick stats for TIYIN Доставка card
  const [couriersCount, setCouriersCount] = useState<number>(0);
  const [onlineCouriersCount, setOnlineCouriersCount] = useState<number>(0);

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

  // Yandex Delivery BYOK API settings (PRO / TIYIN AI)
  const [apiEnabled, setApiEnabled] = useState(Boolean(business.delivery_api_enabled));
  const [yandexToken, setYandexToken] = useState("");
  const [yandexHasToken, setYandexHasToken] = useState(false);
  const [yandexTestMode, setYandexTestMode] = useState(false);
  const [showYandexGuide, setShowYandexGuide] = useState(false);

  // City & Pickup point (Point A)
  const [selectedCity, setSelectedCity] = useState(
    business.city || getCityGeoPreset("Алматы").name
  );
  const [pickupAddress, setPickupAddress] = useState(
    business.delivery_pickup_address ||
      [business.city, business.address].filter(Boolean).join(", ")
  );
  const [pickupLat, setPickupLat] = useState(
    business.delivery_pickup_lat != null ? String(business.delivery_pickup_lat) : ""
  );
  const [pickupLng, setPickupLng] = useState(
    business.delivery_pickup_lng != null ? String(business.delivery_pickup_lng) : ""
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

  const proActive = hasActiveProAccess(business);
  const canTryPro = canActivateFreeProTrial(business);

  const loadDeliveryData = useCallback(async () => {
    if (!accessToken) return;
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
        if (cJson.settings?.city) {
          setSelectedCity(cJson.settings.city);
        }
        if (Array.isArray(cJson.couriers)) {
          setCouriersCount(cJson.couriers.length);
          setOnlineCouriersCount(
            cJson.couriers.filter((c: { is_online?: boolean }) => c.is_online).length
          );
        }
      }
    } catch {
      // ignore
    }
  }, [accessToken]);

  useEffect(() => {
    loadDeliveryData();
  }, [loadDeliveryData]);

  const handleDetectLocation = () => {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      setError("Геолокация не поддерживается в этом браузере. Введите координаты вручную.");
      return;
    }
    setLocating(true);
    setError("");
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setPickupLat(pos.coords.latitude.toFixed(6));
        setPickupLng(pos.coords.longitude.toFixed(6));
        setLocating(false);
        onNotice("Координаты вашей точки забора определены!");
      },
      () => {
        setLocating(false);
        setError("Не удалось получить геолокацию. Скопируйте координаты из 2ГИС или Яндекс Карт.");
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!accessToken) return;
    setSaving(true);
    setError("");
    try {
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
      onNotice("Настройки доставки сохранены и уже активны!");
    } catch {
      setError("Ошибка сети при сохранении настроек доставки.");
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

  return (
    <div className="space-y-4 max-w-2xl">
      <div>
        <h1 className="text-2xl font-bold text-[#1D1D1F]">{view === "rates" ? "Тарифы для покупателей" : view === "yandex" ? "Яндекс Доставка" : "Настройка доставки"}</h1>
        <p hidden={Boolean(view)} className="text-xs sm:text-sm text-[#86868B] mt-0.5">
          Выберите платформу доставки для вашего бизнеса: свои курьеры в TIYIN Доставке или интеграция с Яндекс Доставкой
        </p>
      </div>

      {/* ================================================================= */}
      {/* OPTION 1: TIYIN ДОСТАВКА (STANDALONE PWA APP FOR OWN COURIERS)    */}
      {/* ================================================================= */}
      <div hidden={Boolean(view)} className="tb-hero">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-3.5">
            <span className="w-12 h-12 rounded-2xl bg-[#34C759] text-white flex items-center justify-center shrink-0 shadow-sm">
              <Bike className="w-6 h-6" />
            </span>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-lg font-extrabold tracking-tight">
                  TIYIN Доставка
                </h2>
                <span className="px-2.5 py-0.5 rounded-full bg-[#34C759]/20 text-[#5EE07E] text-[11px] font-bold">
                  Свои курьеры · 0% комиссии
                </span>
              </div>
              <p className="text-xs text-white/75 mt-1 leading-relaxed">
                Отдельная платформа внутри TIYIN OS: управление своими курьерами, живая карта, автораспределение заказов, кабинет курьера и расчёт зарплаты.
              </p>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs text-white/80">
          <span className="px-3 py-1 rounded-full bg-white/10 font-semibold">
            Город: {selectedCity}
          </span>
          <span className="px-3 py-1 rounded-full bg-white/10 font-semibold">
            Курьеров: {couriersCount} {onlineCouriersCount > 0 ? `(на смене: ${onlineCouriersCount})` : ""}
          </span>
          <span className="px-3 py-1 rounded-full bg-white/10 font-semibold inline-flex items-center gap-1">
            <Smartphone className="w-3.5 h-3.5 text-[#5EE07E]" />
            <span>Можно установить как PWA</span>
          </span>
        </div>

        <div className="pt-1">
          <Link
            href="/delivery"
            className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 py-3.5 rounded-2xl bg-[#34C759] hover:bg-[#2DB24E] text-white text-sm font-extrabold shadow-sm transition"
          >
            <span>Открыть TIYIN Доставка</span>
            <ArrowUpRight className="w-4 h-4" />
          </Link>
        </div>
      </div>

      {/* ================================================================= */}
      {/* OPTION 2: ЯНДЕКС ДОСТАВКА (SEPARATE CLEAN CARD)                   */}
      {/* ================================================================= */}
      <form onSubmit={handleSaveSettings} className="space-y-4">
        <div hidden={view === "rates"} className="tb-panel space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <span className="w-11 h-11 rounded-2xl bg-amber-400 text-neutral-950 font-extrabold text-base flex items-center justify-center shrink-0">
                Я
              </span>
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-bold text-base text-[#1D1D1F]">
                    Яндекс Доставка
                  </span>
                  <span className="px-2 py-0.5 rounded-md bg-neutral-950 text-white text-[10px] font-bold">
                    PRO
                  </span>
                </div>
                <div className="text-xs text-[#86868B] mt-0.5">
                  Подключите свой кабинет Яндекс Доставки для бизнеса или используйте его, когда свои курьеры заняты
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {proActive && (
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <span className="text-xs font-semibold text-slate-600">
                    {apiEnabled ? "Вкл" : "Выкл"}
                  </span>
                  <input
                    type="checkbox"
                    checked={apiEnabled}
                    onChange={(e) => {
                      setApiEnabled(e.target.checked);
                      if (e.target.checked) setYandexExpanded(true);
                    }}
                    className="w-5 h-5 rounded border-slate-300 accent-neutral-950"
                  />
                </label>
              )}
              <button
                type="button"
                onClick={() => setYandexExpanded((prev) => !prev)}
                className="px-3 py-1.5 rounded-xl bg-[#F5F5F7] hover:bg-[#EBEBF0] text-xs font-bold text-[#1D1D1F] inline-flex items-center gap-1"
              >
                <span>{yandexExpanded ? "Свернуть" : "Настроить"}</span>
                {yandexExpanded ? (
                  <ChevronUp className="w-3.5 h-3.5" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5" />
                )}
              </button>
            </div>
          </div>

          {yandexExpanded && (
            <>
              {!proActive ? (
                <div className="rounded-2xl bg-amber-50 border border-amber-200/90 p-4 space-y-3">
                  <div className="flex items-start gap-2.5">
                    <Lock className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                    <div className="space-y-1">
                      <div className="font-bold text-xs sm:text-sm text-amber-950">
                        Доступно на тарифе «Бизнес PRO» ({formatKZT(SAAS_PRO_MONTHLY_PRICE)}/мес)
                      </div>
                      <p className="text-xs text-amber-900/85 leading-relaxed">
                        Позволяет вызывать курьеров Яндекса через ваш корпоративный API-токен напрямую с вашего счёта в Яндекс Бизнес.
                      </p>
                    </div>
                  </div>

                  {canTryPro ? (
                    <button
                      type="button"
                      disabled={activatingPro}
                      onClick={onActivateProTrial}
                      className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-neutral-950 hover:bg-neutral-800 disabled:opacity-50 text-white text-xs font-bold transition shadow-sm"
                    >
                      <Zap className="w-3.5 h-3.5 text-amber-400" />
                      <span>
                        {activatingPro
                          ? "Включаем PRO..."
                          : "Попробовать Бизнес PRO бесплатно на 1 месяц"}
                      </span>
                    </button>
                  ) : (
                    <a
                      href="https://t.me/tiyinkz"
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-neutral-950 hover:bg-neutral-800 text-white text-xs font-bold transition"
                    >
                      <span>Продлить Бизнес PRO в Telegram</span>
                    </a>
                  )}
                </div>
              ) : (
                <div className="space-y-4 pt-3 border-t border-slate-100">
                  <div className="flex items-center justify-between gap-3 bg-slate-50 rounded-2xl px-3.5 py-2.5 border border-slate-200/70">
                    <div>
                      <div className="text-xs font-semibold text-neutral-900">
                        Контур Яндекс Доставки
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {yandexTestMode
                          ? "Тестовый контур (b2b.taxi.tst.yandex.net)"
                          : "Боевой контур (b2b.taxi.yandex.net)"}
                      </div>
                    </div>
                    <div className="inline-flex p-0.5 rounded-xl bg-slate-200/80">
                      <button
                        type="button"
                        onClick={() => setYandexTestMode(true)}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition ${
                          yandexTestMode ? "bg-white text-neutral-950 shadow-sm" : "text-slate-600"
                        }`}
                      >
                        Тест
                      </button>
                      <button
                        type="button"
                        onClick={() => setYandexTestMode(false)}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition ${
                          !yandexTestMode ? "bg-neutral-950 text-white shadow-sm" : "text-slate-600"
                        }`}
                      >
                        Боевой
                      </button>
                    </div>
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600">
                        <KeyRound className="w-3.5 h-3.5" />
                        <span>Ваш API-токен Яндекс Доставки для бизнеса</span>
                      </label>
                      {yandexHasToken && (
                        <span className="text-[11px] font-semibold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-md">
                          Токен сохранён (AES-256)
                        </span>
                      )}
                    </div>
                    <input
                      type="password"
                      value={yandexToken}
                      onChange={(e) => setYandexToken(e.target.value)}
                      placeholder={
                        yandexHasToken
                          ? "Оставьте пустым, чтобы не менять сохранённый токен"
                          : "Вставьте OAuth-токен из кабинета Яндекс Доставки"
                      }
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-neutral-900"
                    />
                    <p className="text-[11px] text-slate-400 mt-1 flex items-center gap-1">
                      <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                      <span>Токен шифруется на сервере алгоритмом AES-256-GCM.</span>
                    </p>
                  </div>

                  <div className="rounded-2xl border border-amber-200/70 bg-amber-50/50 overflow-hidden">
                    <button
                      type="button"
                      onClick={() => setShowYandexGuide((prev) => !prev)}
                      className="w-full px-3.5 py-2.5 flex items-center justify-between text-xs font-semibold text-amber-950"
                    >
                      <span>Как получить API-токен в Яндекс Доставке (3 шага)</span>
                      {showYandexGuide ? (
                        <ChevronUp className="w-4 h-4" />
                      ) : (
                        <ChevronDown className="w-4 h-4" />
                      )}
                    </button>
                    {showYandexGuide && (
                      <div className="px-3.5 pb-3.5 text-[11px] text-amber-950 space-y-1.5 leading-relaxed border-t border-amber-200/50 pt-2.5">
                        <div>
                          1. Зарегистрируйте корпоративный кабинет на <strong>dostavka.yandex.kz/business</strong>.
                        </div>
                        <div>
                          2. В личном кабинете Яндекса откройте раздел <strong>«Интеграция / API»</strong> и нажмите <strong>«Получить токен»</strong>.
                        </div>
                        <div>
                          3. Вставьте токен в поле выше, заполните точку забора и нажмите <strong>Сохранить</strong>.
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Pickup point (Point A) */}
                  <div className="pt-3 border-t border-slate-100 space-y-3">
                    <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-400">
                      <MapPin className="w-3.5 h-3.5" />
                      <span>Город и точка забора заказов (Точка А)</span>
                    </div>

                    <div className="grid sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-medium text-slate-600 mb-1">
                          Город
                        </label>
                        <select
                          value={selectedCity}
                          onChange={(e) => {
                            const c = e.target.value;
                            setSelectedCity(c);
                            const preset = getCityGeoPreset(c);
                            setPickupLat(String(preset.lat));
                            setPickupLng(String(preset.lng));
                          }}
                          className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm font-semibold bg-white"
                        >
                          {KZ_CITY_GEO_PRESETS.map((c) => (
                            <option key={c.name} value={c.name}>
                              {c.name}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-600 mb-1">
                          Улица и дом точки забора
                        </label>
                        <input
                          type="text"
                          value={pickupAddress}
                          onChange={(e) => setPickupAddress(e.target.value)}
                          placeholder="ул. Абая 50"
                          className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm"
                        />
                      </div>
                    </div>

                    <div className="grid sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-medium text-slate-600 mb-1">
                          Вход / подъезд / этаж
                        </label>
                        <input
                          type="text"
                          value={pickupEntrance}
                          onChange={(e) => setPickupEntrance(e.target.value)}
                          placeholder="Вход со двора, 1 этаж"
                          className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-600 mb-1">
                          Телефон для курьера
                        </label>
                        <input
                          type="tel"
                          value={pickupPhone}
                          onChange={(e) => setPickupPhone(e.target.value)}
                          placeholder="+7 707 123 45 67"
                          className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm"
                        />
                      </div>
                    </div>

                    <div className="rounded-2xl bg-slate-50 border border-slate-200/80 p-3.5 space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="text-xs font-semibold text-neutral-800">
                          GPS-координаты точки А
                        </div>
                        <button
                          type="button"
                          onClick={handleDetectLocation}
                          disabled={locating}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white hover:bg-slate-100 border border-slate-200 text-xs font-semibold text-neutral-900 transition"
                        >
                          <Navigation className="w-3.5 h-3.5 text-blue-600" />
                          <span>{locating ? "Определяем..." : "Определить по GPS"}</span>
                        </button>
                      </div>
                      <div className="grid grid-cols-2 gap-2.5">
                        <input
                          type="text"
                          value={pickupLat}
                          onChange={(e) => setPickupLat(e.target.value)}
                          placeholder="Широта"
                          className="px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-mono"
                        />
                        <input
                          type="text"
                          value={pickupLng}
                          onChange={(e) => setPickupLng(e.target.value)}
                          placeholder="Долгота"
                          className="px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-mono"
                        />
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </>
          )}
        </div>

        {/* ================================================================= */}
        {/* OPTION 3: STOREFRONT DELIVERY PRICE DISPLAY (FOR CUSTOMERS)       */}
        {/* ================================================================= */}
        <div hidden={view === "yandex"} className="tb-panel space-y-4">
          <div className="flex items-center justify-between gap-3">
            <div>
              <div className="font-bold text-sm sm:text-base text-[#1D1D1F]">
                Условия доставки для покупателей на витрине
              </div>
              <div className="text-xs text-[#86868B] mt-0.5">
                Цена доставки и порог бесплатной доставки в корзине клиента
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
                    placeholder="800"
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

        {error && (
          <div className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-2xl px-4 py-3">
            {error}
          </div>
        )}

        <button
          type="submit"
          disabled={saving}
          className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 py-3.5 rounded-2xl bg-neutral-950 text-white text-sm font-semibold hover:bg-neutral-800 disabled:opacity-50 transition shadow-sm"
        >
          <Save className="w-4 h-4" />
          <span>{saving ? "Сохраняем..." : "Сохранить настройки"}</span>
        </button>
      </form>
    </div>
  );
}
