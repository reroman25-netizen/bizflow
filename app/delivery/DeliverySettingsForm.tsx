"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowLeft, ChevronRight, MapPin } from "lucide-react";
import { PrimaryButton } from "@/components/business-ui";
import { appSettingsRequest, usePickupPoints, type AppSettings, type PickupPoint } from "@/app/dashboard/AppManagement";
import { getCityGeoPreset } from "@/lib/kzGeo";
import { courierTariffKeys, ownDeliveryTerms } from "@/lib/ownDeliveryPricing.cjs";
import { DeliveryMap } from "./DeliveryMap";
import "./delivery-management.css";

type Point = NonNullable<AppSettings["deliveryPoint"]>["pickup"];
type Tariff = "price" | "free" | "minimum";
const emptyMapItems: [] = [];
type Amounts = Partial<Record<Tariff, string>>;
export type DeliveryAppIdentity = { id: string; name: string; logoUrl?: string };
type Methods = { enabled: boolean; pickup: boolean; courier: boolean };
const prices = [
  { key: "price", label: "Стоимость доставки" },
  { key: "free", label: "Бесплатно от" },
  { key: "minimum", label: "Минимальный заказ" },
] as const;

export function appDeliveryConnected(delivery: AppSettings["delivery"]) {
  return delivery.pickup === true || delivery.courier === true;
}

export function DeliveryAppLogo({ name, logoUrl }: Pick<DeliveryAppIdentity, "name" | "logoUrl">) {
  const [failed, setFailed] = useState<string>();
  return <span className="dm-logo" aria-hidden>
    {logoUrl && logoUrl !== failed ? <img src={logoUrl} alt="" onError={() => setFailed(logoUrl)} />
      : Array.from(name)[0]?.toUpperCase() || "?"}
  </span>;
}

function Toggle({ label, value, toggle, disabled }: {
  label: string; value: boolean; toggle: () => void; disabled?: boolean;
}) {
  return <div className="dm-row dm-setting">
    <span className="dm-grow">{label}</span>
    <button type="button" role="switch" aria-label={label} aria-checked={value}
      onClick={toggle} disabled={disabled} className="dm-switch"><span /></button>
  </div>;
}

const available = (status?: string) => status === "ready" || status === "test";
const pointFrom = (point: Omit<PickupPoint, "id" | "is_default" | "revision">, city: string): Point => ({
  address: point.address, city: point.city || city, phone: point.phone,
  lat: point.lat, lng: point.lng, entrance: point.entrance ?? "", comment: point.comment ?? "",
});

export function DeliverySettingsForm({ app, business, token, connecting, close, saved, lock, setHeaderBack }: {
  app: DeliveryAppIdentity; business: string; token?: string; connecting?: boolean;
  close: () => void; saved: (model: AppSettings) => void; lock: (busy: boolean) => void;
  setHeaderBack?: (handler?: () => void) => void;
}) {
  const [model, setModel] = useState<AppSettings>();
  const [methods, setMethods] = useState<Methods>({ enabled: false, pickup: false, courier: false });
  const [amounts, setAmounts] = useState<Amounts>({});
  const [point, setPoint] = useState<Point>();
  const [pointId, setPointId] = useState<string | undefined>();
  const [newPoint, setNewPoint] = useState<Point>();
  const [draft, setDraft] = useState<Point>();
  const [draftId, setDraftId] = useState<string>();
  const [busy, setBusy] = useState(false);
  const submitting = useRef(false);
  const [error, setError] = useState("");
  const [conflict, setConflict] = useState(false);
  const [revision, reload] = useState(0);
  const points = usePickupPoints(business, token, true, revision);
  const section = useRef<HTMLDivElement>(null);
  const editorTitle = useRef<HTMLHeadingElement>(null);
  const settingsTitle = useRef<HTMLHeadingElement>(null);
  const addressScroll = useRef(0);
  const draftTouched = useRef(false);
  const goBack = useRef<() => void>(() => {});

  useEffect(() => {
    const controller = new AbortController();
    void appSettingsRequest(business, app.id, token, { signal: controller.signal, point: true }).then(data => {
      if (controller.signal.aborted) return;
      const connected = appDeliveryConnected(data.delivery);
      const courier = data.delivery.courier === true || Boolean(connecting && !connected && available(data.caps.courier));
      const pickup = data.delivery.pickup === true || Boolean(connecting && !connected && !courier && available(data.caps.pickup));
      setModel(data);
      setMethods({ enabled: connected || Boolean(connecting), pickup, courier });
      setAmounts({});
      setNewPoint(undefined);
      setDraft(undefined);
      const configured = data.deliveryPoint?.pickup;
      setPoint(configured ? pointFrom(configured, String(data.defaults.city || "Алматы")) : undefined);
      setPointId(typeof data.delivery.pickupPoint === "string" ? data.delivery.pickupPoint : undefined);
    }).catch(() => {
      if (!controller.signal.aborted) setError("Не удалось загрузить настройки доставки");
    });
    return () => controller.abort();
  }, [business, app.id, token, connecting, revision]);

  useEffect(() => {
    if (!setHeaderBack) return;
    setHeaderBack(() => goBack.current());
    return () => setHeaderBack();
  }, [setHeaderBack]);

  const terms = model && ownDeliveryTerms(model.defaults, model.delivery);
  const included = terms?.mode === "included";
  const invalidAmount = Object.values(amounts).some(value => value !== "" && (!/^\d{1,10}$/.test(value) || Number(value) > 2147483647));
  const valid = !methods.enabled || Boolean(
    (methods.pickup || methods.courier) && point?.address.trim() && points.inline &&
    (!methods.pickup || available(model?.caps.pickup)) && (!methods.courier || available(model?.caps.courier)) &&
    (!methods.courier || !invalidAmount)
  );
  const validPoint = Boolean(draft?.address.trim() && draft.city.trim() &&
    /^[0-9+(). -]*$/.test(draft.phone) && (draft.lat === null) === (draft.lng === null));

  function startAddress() {
    if (!point || !points.inline) return;
    addressScroll.current = window.scrollY;
    draftTouched.current = false;
    setDraft(point);
    setDraftId(newPoint ? undefined : pointId ?? model?.deliveryPoint?.pointId ?? undefined);
    requestAnimationFrame(() => {
      editorTitle.current?.focus({ preventScroll: true });
      section.current?.scrollIntoView({ block: "start" });
    });
  }

  function finishAddress(commit: boolean) {
    if (commit && draft && draftTouched.current) {
      setPoint(draft);
      setPointId(draftId);
      setNewPoint(draftId ? undefined : draft);
    }
    setDraft(undefined);
    requestAnimationFrame(() => {
      settingsTitle.current?.focus({ preventScroll: true });
      window.scrollTo(0, addressScroll.current);
    });
  }

  const editPoint = useCallback((partial: Partial<Point>) => {
    draftTouched.current = true;
    setDraft(current => current ? { ...current, ...partial } : current);
    setDraftId(undefined);
  }, []);
  const selectCoords = useCallback((lat: number, lng: number) => editPoint({ lat, lng }), [editPoint]);

  goBack.current = () => {
    if (!submitting.current) {
      if (draft) finishAddress(false);
      else close();
    }
  };

  async function save() {
    if (submitting.current || !model || !valid || conflict) return;
    submitting.current = true;
    setBusy(true);
    lock(true);
    setError("");
    try {
      const value: AppSettings["delivery"] = { yandex: false, ...model.delivery, pickup: methods.enabled && methods.pickup, courier: methods.enabled && methods.courier };
      if (methods.enabled) {
        if (pointId) value.pickupPoint = pointId;
        if (methods.courier) {
          for (const { key } of prices) {
            if ((!included || key === "minimum") && amounts[key] !== undefined) value[courierTariffKeys[key]] = amounts[key] === "" ? null : Number(amounts[key]);
          }
        }
      }
      const result = await appSettingsRequest(business, app.id, token, { body: {
        action: "configure", id: app.id, section: "delivery", expected: model.revision, value,
        ...(methods.enabled && newPoint ? { pickupDetails: newPoint } : {}),
      } });
      saved(result);
    } catch (reason) {
      setConflict(reason === 409);
      setError(reason === 409 ? "Настройки изменились. Обновите их перед сохранением." :
        reason === 422 ? "Один из способов доставки недоступен." :
        reason === 400 ? "Проверьте адрес, контакты и суммы." : "Не удалось сохранить настройки.");
    } finally {
      submitting.current = false;
      setBusy(false);
      lock(false);
    }
  }

  function refresh() {
    if (busy) return;
    setConflict(false);
    setError("");
    setModel(undefined);
    reload(value => value + 1);
  }

  return <div ref={section} className="dm-screen">
    {!setHeaderBack && <button type="button" className="dm-back" disabled={busy} onClick={() => goBack.current()}>
      <ArrowLeft size={17} />Назад
    </button>}
    {draft ? <>
      <h2 ref={editorTitle} tabIndex={-1}>Точка забора</h2>
      <p className="dm-muted">{model?.name ?? app.name}</p>
      <div className="dm-card dm-point-form">
        {points.points.length > 0 && <label>
          Сохранённая точка
          <select className="dm-field" value={draftId ?? ""} onChange={event => {
            const selected = points.points.find(item => item.id === event.target.value);
            if (!selected) { setDraftId(undefined); return; }
            draftTouched.current = true;
            setDraft(pointFrom(selected, draft.city));
            setDraftId(selected.id);
          }}>
            <option value="">Свой адрес</option>
            {points.points.filter(item => item.address).map(item => <option key={item.id} value={item.id}>{item.address}</option>)}
          </select>
        </label>}
        <label>Город<input className="dm-field" required maxLength={80} value={draft.city} onChange={e => editPoint({ city: e.target.value })} /></label>
        <label>Адрес<input className="dm-field" required maxLength={300} value={draft.address} onChange={e => editPoint({ address: e.target.value })} /></label>
        <label>Контактный телефон<input className="dm-field" type="tel" maxLength={32} value={draft.phone} onChange={e => editPoint({ phone: e.target.value })} /></label>
        <label>Подъезд или вход<input className="dm-field" maxLength={180} value={draft.entrance} onChange={e => editPoint({ entrance: e.target.value })} /></label>
        <label>Комментарий для курьера<textarea className="dm-field" rows={2} maxLength={500} value={draft.comment} onChange={e => editPoint({ comment: e.target.value })} /></label>
        <div aria-label="Выбор точки на карте">
          <DeliveryMap pickupLat={draft.lat ?? getCityGeoPreset(draft.city).lat} pickupLng={draft.lng ?? getCityGeoPreset(draft.city).lng}
            cityLabel={draft.city} couriers={emptyMapItems} activeDeliveries={emptyMapItems} interactiveSelect onSelectCoords={selectCoords} />
        </div>
        <p className="dm-muted">{draft.lat === null ? "Нажмите на карту, чтобы отметить точку забора." : "Координаты выбраны"}</p>
      </div>
      <PrimaryButton className="dm-primary" onClick={() => finishAddress(true)} disabled={!validPoint}>Готово</PrimaryButton>
    </> : <>
      <div className="dm-profile">
        <DeliveryAppLogo name={model?.name ?? app.name} logoUrl={app.logoUrl} />
        <h2 ref={settingsTitle} tabIndex={-1}>{model?.name ?? app.name}</h2>
        <p className="dm-muted">Настройки доставки</p>
      </div>
      {error && <p role="alert" className="dm-error">{error}</p>}
      {!model && !error && <p role="status" className="dm-muted">Загружаем настройки…</p>}
      {(!model && error || conflict) && <button type="button" className="dm-button" onClick={refresh}>Обновить настройки</button>}
      {model && <fieldset disabled={busy}>
        <div className="dm-card">
          <Toggle label="Доставка подключена" value={methods.enabled} toggle={() => setMethods({
            ...methods, enabled: !methods.enabled,
            ...(methods.enabled || methods.pickup || methods.courier ? {} :
              available(model.caps.courier) ? { courier: true } : { pickup: available(model.caps.pickup) }),
          })} />
        </div>
        {methods.enabled && <>
          <h3 className="dm-label">Способы получения</h3>
          <div className="dm-card">
            <Toggle label="Самовывоз" value={methods.pickup} disabled={!methods.pickup && !available(model.caps.pickup)}
              toggle={() => setMethods({ ...methods, pickup: !methods.pickup })} />
            <Toggle label="Свой курьер" value={methods.courier} disabled={!methods.courier && !available(model.caps.courier)}
              toggle={() => setMethods({ ...methods, courier: !methods.courier })} />
          </div>
          {(!methods.pickup && !methods.courier) && <p className="dm-muted">Выберите способ получения.</p>}
          <h3 className="dm-label">Точка забора</h3>
          <button type="button" className="dm-card dm-row dm-address"
            disabled={!point || !points.inline} onClick={startAddress}>
            <MapPin size={23} /><span className="dm-grow">
              <strong>{point?.address || "Указать адрес"}</strong>
              <span className="dm-muted">Адрес и контакты</span>
            </span><ChevronRight size={17} />
          </button>
          {points.state !== "ready" && <p className="dm-muted">{points.state === "loading" ? "Загружаем точки забора…" :
            points.state === "disabled" ? "Справочник точек забора не подключён." : "Не удалось загрузить точки забора."}</p>}
          {methods.courier && <>
            <h3 className="dm-label">Условия доставки</h3>
            <div className="dm-card">
              {included && <div className="dm-row dm-setting"><span className="dm-grow">Стоимость доставки</span><strong>Включена в цену</strong></div>}
              {prices.filter(field => !included || field.key === "minimum").map(({ key, label }) => {
                const override = courierTariffKeys[key];
                const oldValue = Object.hasOwn(model.delivery, override) ? model.delivery[override] : model.delivery[key];
                const inherited = amounts[key] === "" ? model.defaults[key] : terms?.[key];
                return <label key={key} className="dm-row dm-setting">
                  <span className="dm-grow">{label}</span>
                  <input className="dm-field dm-amount" inputMode="numeric" maxLength={10}
                    value={amounts[key] ?? (oldValue == null ? "" : String(oldValue))}
                    placeholder={key === "free" && !Number(inherited) || inherited == null ? "—" : String(inherited)}
                    onChange={event => {
                      const value = event.target.value;
                      if (/^\d*$/.test(value)) setAmounts(current => ({ ...current, [key]: value }));
                    }} />
                  <span className="dm-muted">₸</span>
                </label>;
              })}
            </div>
            {!included && <p className="dm-muted">Пустое поле сохраняет тариф бизнеса. 0 ₸ за доставку — бесплатно, 0 в пороге — без порога.</p>}
          </>}
        </>}
        <PrimaryButton className="dm-primary" disabled={busy || !valid || conflict} onClick={() => void save()}>
          {busy ? "Сохраняем…" : "Сохранить"}
        </PrimaryButton>
      </fieldset>}
    </>}
  </div>;
}
