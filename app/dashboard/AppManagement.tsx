import { useEffect, useState, type ChangeEvent } from "react";
import {
  Banknote,
  Check,
  CreditCard,
  Gift,
  Truck,
  Image as Picture,
  Upload,
} from "lucide-react";
import { Card, PrimaryButton } from "@/components/business-ui";
import { getSupabaseClient } from "@/lib/supabaseClient";
import { evaluateClientDelivery } from "@/lib/deliveryPricing";
import { providers } from "./PayOverview";
import { useMedia } from "./AppStudio";
import { StorefrontAddress } from "./StorefrontAddress";
import { uploadSlideMedia } from "@/lib/uploadSlideMedia";

export const sections: Record<string, string> = {
  "Информация о приложении": "profile",
  Оплата: "payments",
  Доставка: "delivery",
  Бонусы: "bonuses",
};
export const pending: Record<string, string> = {
  Клиенты:
    "Список появится после подключения отдельных регистраций и клиентских сессий. Общая база бизнеса доступна во «Входящих».",
  Регистрация:
    "Независимый вход и сессии приложения ожидают подключения. Текущий способ входа клиентов сохранён.",
  Продвижение:
    "Каналы привлечения будут доступны после подключения публичного адреса и учёта переходов приложения.",
  "Ссылки и QR":
    "Публичный адрес приложения ещё не подключён. Действующие ссылки и QR-коды витрины по-прежнему работают.",
};
const labels = {
  ready: "Подключено",
  test: "Тестовый режим",
  off: "Выключено у бизнеса",
  missing: "Настройка не завершена",
  plan: "Требуется активный PRO",
};
type Cap = keyof typeof labels;
type Fields = Record<string, string | boolean | number | null>;
export type AppSettings = {
  business: string;
  id: string;
  revision: number;
  name: string;
  shop: boolean;
  caps: Record<string, Cap>;
  defaults: Record<string, string | number | null>;
  profile: Fields;
  payments: Fields;
  delivery: Fields;
  bonuses: Fields;
  deliveryPoint?: { pointId: string | null; customerPickup: string; pickup: {
    city: string; address: string; lat: number | null; lng: number | null; phone: string; entrance: string; comment: string;
  } };
};
const empty: Record<string, Fields> = {
  payments: {
    kaspi: false,
    halyk: false,
    freedom: false,
    manual: false,
    cash: false,
  },
  delivery: { pickup: true, courier: false, yandex: false },
  bonuses: { bonuses: false },
};
const allowed = (cap: Cap) => cap === "ready" || cap === "test";
export type PickupPoint = {
  id: string;
  address: string;
  lat: number | null;
  lng: number | null;
  phone: string;
  is_default: boolean;
  revision: number;
  city?: string | null;
  comment?: string;
  entrance?: string;
};

export function usePickupPoints(business: string, accessToken: string | undefined, active: boolean, version = 0) {
  const [result, setResult] = useState<{ business: string; state: "loading" | "ready" | "disabled" | "error"; points: PickupPoint[]; inline?: boolean }> ({
    business, state: "loading", points: [],
  });
  useEffect(() => {
    if (!active) return;
    const c = new AbortController();
    void (async () => {
      const token = accessToken || (await getSupabaseClient().auth.getSession()).data.session?.access_token;
      if (!token) throw Error();
      const res = await fetch("/api/dashboard/delivery?resource=pickup-points", {
        signal: c.signal, cache: "no-store",
        headers: { Authorization: "Bearer " + token, "X-Tiyin-Business": business },
      });
      if (res.status === 404) {
        if (!c.signal.aborted) setResult({ business, state: "disabled", points: [] });
        return;
      }
      if (!res.ok) throw Error();
      const data = await res.json();
      if (!c.signal.aborted) setResult({ business, state: "ready", points: data.points, inline: data.inline === true });
    })().catch(() => { if (!c.signal.aborted) setResult({ business, state: "error", points: [] }); });
    return () => c.abort();
  }, [business, accessToken, active, version]);
  return result.business === business ? result : { business, state: "loading" as const, points: [] };
}

type Props = {
  business: string;
  id: string;
  section: string;
  accessToken?: string;
  done: (name: string, shop: boolean) => void;
  lock: (busy: boolean) => void;
  onAddressSaved?: () => void;
};
export async function appSettingsRequest(business: string, id: string, accessToken?: string,
  { signal, body, point = false }: { signal?: AbortSignal; body?: object; point?: boolean } = {}) {
  const token = accessToken || (await getSupabaseClient().auth.getSession()).data.session?.access_token;
  if (!token) throw Error();
  const query = new URLSearchParams({ action: "management", id, ...(point ? { deliveryPoint: "1" } : {}) });
  const res = await fetch("/api/dashboard/apps" + (body ? "" : "?" + query), {
    signal, cache: "no-store", method: body ? "POST" : "GET",
    headers: { Authorization: "Bearer " + token, "X-Tiyin-Business": business, "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) throw res.status;
  const state: AppSettings = await res.json();
  if (state.business !== business || state.id !== id) throw Error();
  return state;
}

export function AppManagement({ business, id, section, accessToken, done, lock, onAddressSaved }: Props) {
  const [model, load] = useState<AppSettings>(),
    [value, edit] = useState<Fields>({}),
    [tick, reload] = useState(0);
  const [busy, saving] = useState(false),
    [error, warn] = useState(""),
    [conflict, stale] = useState(false);
  const media = useMedia({ business, id }, section === "profile");
  const [assetField, selectAssetField] = useState<"logo" | "pwaIcon">("logo");
  const [uploaded, rememberUpload] = useState<Record<string, string>>({});
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState("");
  useEffect(() => {
    const c = new AbortController();
    load(undefined);
    warn("");
    stale(false);
    appSettingsRequest(business, id, accessToken, { signal: c.signal })
      .then((r) => {
        if (c.signal.aborted) return;
        edit(
          section === "profile"
            ? { ...r.profile, name: r.name, shop: r.shop }
            : {
                ...empty[section],
                ...r[section as "payments" | "delivery" | "bonuses"],
              },
        );
        load(r);
      })
      .catch(() => {
        if (!c.signal.aborted) warn("Настройки недоступны");
      });
    return () => c.abort();
  }, [business, id, section, tick, accessToken]);
  if (!model)
    return error ? (
      <>
        <p role="alert">{error}</p>
        <button onClick={() => reload(tick + 1)}>Повторить</button>
      </>
    ) : (
      <p role="status">Проверяем настройки…</p>
    );
  const { caps, defaults, revision } = model;
  const invalid = Object.keys(caps).some(
    (k) => value[k] === true && !allowed(caps[k]),
  );
  function put(k: string, v?: string | boolean | number) {
    edit((old) => {
      const next = { ...old };
      if (v === undefined || v === "") delete next[k];
      else next[k] = v;
      return next;
    });
  }
  async function save() {
    saving(true);
    lock(true);
    warn("");
    try {
      const cleaned = Object.fromEntries(
        Object.entries(value)
          .map(([k, v]) => [k, typeof v === "string" ? v.trim() : v])
          .filter(([, v]) => v !== ""),
      );
      const result = await appSettingsRequest(business, id, accessToken, { body: {
        action: "configure", id, section, value: cleaned, expected: revision,
      } });
      done(result.name, result.shop);
    } catch (e) {
      stale(e === 409 || e === 422);
      warn(
        e === 409
          ? "Настройки изменены на другом устройстве. Ваши правки остались в форме."
          : e === 422
            ? "Подключение или файл больше недоступны. Проверьте настройки бизнеса."
            : e === 400
              ? "Проверьте поля. Укажите номера телефонов и имена профилей без ссылок."
              : "Не удалось сохранить настройки.",
      );
    } finally {
      saving(false);
      lock(false);
    }
  }
  function toggle(key: string, name: string, Icon = CreditCard, hint?: string) {
    const cap = caps[key],
      ok = allowed(cap),
      checked = value[key] === true;
    return (
      <button
        type="button"
        key={key}
        role="switch"
        aria-label={name}
        aria-checked={checked}
        disabled={!ok && !checked}
        className="tb-row tb-link am-toggle"
        onClick={() => put(key, !checked)}
      >
        <span className={"tb-icon am-" + key}>
          <Icon />
        </span>
        <span className="tb-grow">
          <strong>{name}</strong>
          <span
            className={
              "tb-muted am-caption " + (!ok && checked ? "am-alert" : "")
            }
          >
            {ok && hint ? hint : labels[cap]}
            {!ok && checked ? " · отключите способ" : ""}
          </span>
        </span>
        <span className="am-knob" />
      </button>
    );
  }
  function field(
    key: string,
    label: string,
    max = 180,
    numeric = false,
    inherit = key,
  ) {
    const fallback = section === "profile" ? undefined : defaults[inherit];
    return (
      <label className="am-field" key={key}>
        {label}
        <input
          className="ta-input"
          value={String(value[key] ?? "")}
          inputMode={
            numeric
              ? "numeric"
              : key === "phone" || key === "whatsapp"
                ? "tel"
                : "text"
          }
          maxLength={max}
          placeholder={
            fallback != null && fallback !== ""
              ? String(fallback)
              : key === "name"
                ? "Название"
                : "Не задано"
          }
          onChange={(e) => {
            const raw = e.target.value;
            if (!numeric) put(key, raw);
            else if (/^\d{0,10}$/.test(raw) && Number(raw) <= 2147483647)
              put(key, raw ? Number(raw) : undefined);
          }}
        />
      </label>
    );
  }
  const mode = value.mode ?? defaults.mode ?? "fixed";
  const summary = evaluateClientDelivery(
    {
      delivery_enabled: true,
      delivery_pricing_mode: String(mode),
      delivery_fixed_price: Number(value.price ?? defaults.price ?? 0),
      delivery_free_from: Number(value.free ?? defaults.free ?? 0),
      delivery_min_order: Number(value.minimum ?? defaults.minimum ?? 0),
    },
    0,
  );
  const imageUrl = (id: Fields[string] | undefined) =>
    typeof id === "string" ? uploaded[id] ?? media.assets.find((a) => a.id === id)?.url : undefined;
  const logo = imageUrl(value.logo);
  const pwaIcon = imageUrl(value.pwaIcon) ?? logo;

  async function uploadImage(event: ChangeEvent<HTMLInputElement>) {
    const input = event.currentTarget;
    const file = input.files?.[0];
    if (!file) return;
    setUploading(true);
    setUploadError("");
    lock(true);
    try {
      const result = await uploadSlideMedia({ businessId: business, appId: id, file });
      if (!result.url || !result.assetId) {
        setUploadError(result.error ?? "Не удалось загрузить изображение.");
        return;
      }
      const { assetId, url } = result;
      rememberUpload((old) => ({ ...old, [assetId]: url }));
      put(assetField, assetId);
      media.refresh();
    } finally {
      input.value = "";
      lock(false);
      setUploading(false);
    }
  }
  return (
    <div className="am-settings">
      <div className="am-scope">
        {typeof window !== "undefined" &&
        location.pathname.startsWith("/pwa51/")
          ? "Тестовый режим · Настройки применяются к этому приложению."
          : process.env.NEXT_PUBLIC_TIYIN_APPS === "1"
            ? "Настройки применяются только к этому приложению."
            : "Настройки этого приложения вступят в силу после подключения нового движка."}
      </div>
      <fieldset disabled={busy || uploading}>
        {section === "payments" && (
          <>
            <h3>TIYIN PAY</h3>
            <Card>
              <div>
                {toggle("kaspi", providers.kaspi)}
                {toggle("halyk", providers.halyk)}
                {toggle("freedom", providers.freedom)}
                {(caps.manual === "ready" || value.manual === true) &&
                  toggle("manual", "Halyk Bank", CreditCard, "QR или карта")}
              </div>
            </Card>
            <Card>
              {toggle(
                "cash",
                "При получении",
                Banknote,
                "Наличными или по согласованию",
              )}
            </Card>
            <p className="tb-muted">
              Подключения и реквизиты общие для бизнеса. Настройте недоступные
              способы в «Сервисы → Оплаты».
            </p>
          </>
        )}
        {section === "delivery" && (
          <>
            <Card>{toggle("yandex", "Яндекс Доставка", Truck)}</Card>
            {value.yandex === true && (
              <>
                <h3>Условия доставки</h3>
                <label className="am-field">
                  Тариф
                  <select
                    className="ta-input"
                    value={String(value.mode ?? "")}
                    onChange={(e) => put("mode", e.target.value)}
                  >
                    <option value="">Как у бизнеса</option>
                    <option value="fixed">Фиксированная стоимость</option>
                    <option value="included">Включена в цену</option>
                  </select>
                </label>
                <div className="am-prices">
                  {mode === "fixed" && (
                    <>
                      {field("price", "Стоимость, ₸", 10, true)}
                      {field("free", "Бесплатно от, ₸", 10, true)}
                    </>
                  )}
                  {field("minimum", "Мин. заказ, ₸", 10, true)}
                </div>
                <div className="am-scope">{summary.summaryLine}</div>
              </>
            )}
            <p className="tb-muted">
              Пустые поля используют данные бизнеса. Ноль снимает порог.
            </p>
          </>
        )}
        {section === "bonuses" && (
          <>
            <Card>
              {toggle(
                "bonuses",
                "Участие в программе",
                Gift,
                "Общие бонусы бизнеса",
              )}
            </Card>
            <Card>
              <strong>Правила бизнеса</strong>
              <span>Начисление · {defaults.percent ?? 0}%</span>
              <span>Списание · до {defaults.redeem ?? 0}%</span>
            </Card>
            <p className="tb-muted">
              Баланс клиента общий для бизнеса. Отключение участия сохраняет
              баланс и правила программы.
            </p>
          </>
        )}
        {section === "profile" && (
          <>
            <div className="tb-row">
              {logo ? (
                <img className="am-logo" src={logo} alt="Логотип" />
              ) : (
                <span className="tb-icon">
                  <Picture />
                </span>
              )}
              <strong className="tb-grow">Логотип</strong>
              <button
                type="button"
                className="am-reset"
                disabled={!value.logo}
                onClick={() => put("logo")}
              >
                {value.logo ? "Сбросить" : "По названию"}
              </button>
            </div>
            <div className="tb-row">
              {pwaIcon ? <img className="am-logo" src={pwaIcon} alt="Иконка PWA" />
                : <span className="tb-icon"><Picture /></span>}
              <strong className="tb-grow">Иконка PWA</strong>
              <button type="button" className="am-reset" disabled={!value.pwaIcon}
                onClick={() => put("pwaIcon")}>
                {value.pwaIcon ? "Использовать логотип" : "По умолчанию"}
              </button>
            </div>
            <label className="am-field">
              Изображение для
              <select className="ta-input" value={assetField}
                onChange={(e) => selectAssetField(e.target.value === "pwaIcon" ? "pwaIcon" : "logo")}>
                <option value="logo">Логотипа витрины</option>
                <option value="pwaIcon">Иконки PWA</option>
              </select>
            </label>
            <label className="tb-row">
              <Upload size={18} />
              <span className="tb-grow">{uploading ? "Загружаем…" : assetField === "logo" ? "Загрузить логотип" : "Загрузить иконку"}</span>
              <input type="file" className="sr-only" accept="image/*" onChange={(event) => void uploadImage(event)} />
            </label>
            {uploadError && <p role="alert" className="am-alert">{uploadError}</p>}
            <p className="tb-muted">Или выберите изображение из медиатеки</p>
            <div className="am-images">
              {media.assets
                .filter((a) => a.kind === "image" && !a.archived)
                .map((a, i) => (
                  <button
                    type="button"
                    key={a.id}
                    aria-label={(assetField === "logo" ? "Логотип " : "Иконка ") + (i + 1)}
                    aria-pressed={a.id === value[assetField]}
                    onClick={() => put(assetField, a.id)}
                  >
                    <img alt="" src={a.url} />
                    {a.id === value[assetField] && <Check size={16} />}
                  </button>
                ))}
            </div>
            {media.error && <p role="status" className="tb-muted">{media.error}</p>}
            {field("name", "Название витрины", 40)}
            {field("pwaShortName", "Короткое имя PWA", 12)}
            <label className="am-field">
              Цвет оформления
              <span className="flex items-center gap-2">
                <input type="color" aria-label="Выбрать цвет оформления"
                  value={/^#[0-9a-f]{6}$/i.test(String(value.brandColor)) ? String(value.brandColor) : "#111827"}
                  onChange={(e) => put("brandColor", e.target.value)} />
                <input className="ta-input" aria-label="Код цвета" value={String(value.brandColor ?? "")}
                  maxLength={7} placeholder="Текущий цвет"
                  onChange={(e) => put("brandColor", e.target.value)} />
              </span>
            </label>
            {process.env.NEXT_PUBLIC_TIYIN_APPS === "1" && (
              <StorefrontAddress business={business} app={id} name={model.name} lock={lock} onSaved={onAddressSaved} />
            )}
            <label className="am-field">
              Тип приложения
              <select
                className="ta-input"
                value={value.shop ? "shop" : "company"}
                onChange={(e) => put("shop", e.target.value === "shop")}
              >
                <option value="shop">Магазин</option>
                <option value="company">Компания</option>
              </select>
            </label>
            <label className="am-field">
              Описание
              <textarea
                className="ta-input"
                rows={3}
                maxLength={500}
                placeholder="Описание витрины"
                value={String(value.description ?? "")}
                onChange={(e) =>
                  put("description", e.target.value.replace(/[\r\n]/g, " "))
                }
              />
            </label>
            {field("phone", "Телефон", 40)}
            {field("address", "Адрес")}
            {field("hours", "График работы", 120)}
            <h3>Социальные сети</h3>
            {field("whatsapp", "WhatsApp · телефон", 40)}
            {field("telegram", "Telegram · имя пользователя", 64)}
            {field("instagram", "Instagram · имя пользователя", 64)}
          </>
        )}
      </fieldset>
      <div className="am-footer">
        {(error || invalid) && (
          <p role="alert" className="am-alert">
            {error ||
              "Выбранный сервис недоступен. Снимите выбор или проверьте подключение бизнеса."}
          </p>
        )}
        {conflict && (
          <button className="am-reset" onClick={() => reload(tick + 1)}>
            Отменить мои правки и обновить
          </button>
        )}
        <PrimaryButton
          disabled={
            busy ||
            uploading ||
            invalid ||
            conflict ||
            (section === "profile" && !String(value.name ?? "").trim())
          }
          onClick={save}
        >
          {busy ? "Сохраняем…" : "Сохранить"}
        </PrimaryButton>
      </div>
    </div>
  );
}
