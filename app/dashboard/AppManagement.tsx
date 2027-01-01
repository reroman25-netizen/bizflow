import { useEffect, useState } from "react";
import {
  Banknote,
  Bike,
  Check,
  CreditCard,
  Gift,
  MapPin,
  Truck,
  Image as Picture,
} from "lucide-react";
import { Card, PrimaryButton } from "@/components/business-ui";
import { getSupabaseClient } from "@/lib/supabaseClient";
import { evaluateClientDelivery } from "@/lib/deliveryPricing";
import { providers } from "./PayOverview";
import { useMedia } from "./AppStudio";
import { DeliveryMap } from "@/app/delivery/DeliveryMap";
import { getCityGeoPreset } from "@/lib/kzGeo";
import { StorefrontAddress } from "./StorefrontAddress";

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
type Fields = Record<string, string | boolean | number>;
type Settings = {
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
  pickupVersion?: number;
  connectCourier?: boolean;
  done: (name: string, shop: boolean) => void;
  lock: (busy: boolean) => void;
};
export function AppManagement({ business, id, section, accessToken, pickupVersion, connectCourier, done, lock }: Props) {
  const [model, load] = useState<Settings>(),
    [value, edit] = useState<Fields>({}),
    [tick, reload] = useState(0);
  const [busy, saving] = useState(false),
    [error, warn] = useState(""),
    [conflict, stale] = useState(false);
  const media = useMedia({ business, id }, section === "profile");
  const { state: pointsState, points, inline } = usePickupPoints(business, accessToken, section === "delivery", pickupVersion);
  const [pickupDraft, setPickupDraft] = useState<{
    city: string; address: string; lat: string; lng: string; phone: string; comment: string;
  }>();
  async function request(signal?: AbortSignal, body?: object) {
    const token = accessToken || (await getSupabaseClient().auth.getSession()).data.session?.access_token;
    if (!token) throw Error();
    const res = await fetch(
      "/api/dashboard/apps" +
        (body ? "" : "?" + new URLSearchParams({ action: "management", id })),
      {
        signal,
        cache: "no-store",
        method: body ? "POST" : "GET",
        headers: {
          Authorization: "Bearer " + token,
          "X-Tiyin-Business": business,
          "Content-Type": "application/json",
        },
        body: body ? JSON.stringify(body) : undefined,
      },
    );
    if (!res.ok) throw res.status;
    const state: Settings = await res.json();
    if (state.business !== business || state.id !== id) throw Error();
    return state;
  }
  useEffect(() => {
    const c = new AbortController();
    load(undefined);
    setPickupDraft(undefined);
    warn("");
    stale(false);
    request(c.signal)
      .then((r) => {
        if (c.signal.aborted) return;
        edit(
          section === "profile"
            ? { ...r.profile, name: r.name, shop: r.shop }
            : {
                ...empty[section],
                ...r[section as "payments" | "delivery" | "bonuses"],
                ...(section === "delivery" && connectCourier && allowed(r.caps.courier) ? { courier: true } : {}),
              },
        );
        load(r);
      })
      .catch(() => {
        if (!c.signal.aborted) warn("Настройки недоступны");
      });
    return () => c.abort();
  }, [business, id, section, tick, connectCourier]);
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
    const next = { ...value };
    if (v === undefined || v === "") delete next[k];
    else next[k] = v;
    edit(next);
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
      const result = await request(undefined, {
        action: "configure",
        id,
        section,
        value: cleaned,
        expected: revision,
        ...(section === "delivery" && pickupDraft && (value.pickup || value.courier) ? {
          pickupDetails: {
            ...pickupDraft,
            lat: pickupDraft.lat.trim() ? Number(pickupDraft.lat) : null,
            lng: pickupDraft.lng.trim() ? Number(pickupDraft.lng) : null,
          },
        } : {}),
      });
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
    const fallback = defaults[inherit];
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
  const logo = media.assets.find((a) => a.id === (value.logo ?? defaults.logo));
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
      <fieldset disabled={busy}>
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
            <Card>
              <div>
                {toggle("pickup", "Самовывоз", MapPin, "Из точки выдачи")}
                {toggle("courier", "Свой курьер", Bike, "Доставка бизнеса")}
                {toggle("yandex", "Яндекс Доставка", Truck)}
              </div>
            </Card>
            {pointsState === "ready" && (value.pickup === true || value.courier === true) && (
              <label className="am-field">
                Точка для своих курьеров и самовывоза
                <select className="ta-input" value={String(value.pickupPoint ?? "")}
                  onChange={event => { put("pickupPoint", event.target.value); setPickupDraft(undefined); }}>
                  <option value="">Точка по умолчанию</option>
                  {points.filter(point => point.address).map(point => (
                    <option key={point.id} value={point.id}>{point.address}</option>
                  ))}
                </select>
              </label>
            )}
            {inline && !!(value.pickup || value.courier) && (
              pickupDraft ? (
                <Card>
                  <div className="am-prices">
                    {([["city","Город"],["address","Адрес точки забора"],["lat","Широта"],["lng","Долгота"],
                      ["phone","Контактный телефон"],["comment","Комментарий для курьера"]] as const).map(([key,label]) => (
                      <label className="am-field" key={key}>{label}
                        <input className="ta-input" value={pickupDraft[key]}
                          inputMode={key === "lat" || key === "lng" ? "decimal" : key === "phone" ? "tel" : "text"}
                          onChange={e => setPickupDraft({ ...pickupDraft, [key]: e.target.value })} />
                      </label>
                    ))}
                  </div>
                  <DeliveryMap pickupLat={Number(pickupDraft.lat) || getCityGeoPreset(pickupDraft.city).lat}
                    pickupLng={Number(pickupDraft.lng) || getCityGeoPreset(pickupDraft.city).lng}
                    cityLabel={pickupDraft.city} couriers={[]} activeDeliveries={[]} interactiveSelect
                    onSelectCoords={(lat, lng) => setPickupDraft({ ...pickupDraft, lat: String(lat), lng: String(lng) })} />
                  <button type="button" className="am-reset" onClick={() => setPickupDraft(undefined)}>Отменить правку точки</button>
                </Card>
              ) : (
                <button type="button" className="am-reset" onClick={() => {
                  const point = points.find(p => p.id === value.pickupPoint) ?? points.find(p => p.is_default);
                  setPickupDraft({ city: point?.city || String(defaults.city || ""),
                    address: point?.address ?? "", lat: String(point?.lat ?? ""), lng: String(point?.lng ?? ""),
                    phone: point?.phone ?? "", comment: point?.comment ?? "" });
                }}>Указать адрес и контакты точки</button>
              )
            )}
            {pointsState === "error" && <p role="alert">Не удалось загрузить точки забора.</p>}
            {value.pickup === true && !value.pickupPoint && (pointsState === "disabled" || value.address) &&
              field("address", "Адрес самовывоза", 180, false, "pickup")}
            {(value.courier === true || value.yandex === true) && (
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
              Подключения курьеров остаются общими.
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
                <img className="am-logo" src={logo.url} alt="Логотип" />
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
                {value.logo ? "Как у бизнеса" : "От бизнеса"}
              </button>
            </div>
            <div className="am-images">
              {media.assets
                .filter((a) => a.kind === "image" && !a.archived)
                .map((a, i) => (
                  <button
                    type="button"
                    key={a.id}
                    aria-label={"Логотип " + (i + 1)}
                    aria-pressed={a.id === value.logo}
                    onClick={() => put("logo", a.id)}
                  >
                    <img alt="" src={a.url} />
                    {a.id === value.logo && <Check size={16} />}
                  </button>
                ))}
            </div>
            <p className="tb-muted">
              {media.error ||
                "Добавляйте изображения в медиатеке. Пустые поля наследуют данные бизнеса."}
            </p>
            {field("name", "Название витрины", 40)}
            {process.env.NEXT_PUBLIC_TIYIN_APPS === "1" && (
              <StorefrontAddress business={business} app={id} name={model.name} lock={lock} />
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
                placeholder={String(defaults.description || "Как у бизнеса")}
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
