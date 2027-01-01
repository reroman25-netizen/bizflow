"use client";

import { useEffect, useState } from "react";
import { Card, MenuRow, PrimaryButton } from "@/components/business-ui";
import { MapPin, Plus } from "lucide-react";
import { AppManagement, usePickupPoints, type PickupPoint } from "./AppManagement";

type App = { id: string; name: string; legacy?: boolean };
const blank = { address: "", lat: "", lng: "", phone: "" };

export function DeliveryPickupSettings({ business, token }: { business: string; token: string }) {
  const [version, reload] = useState(0);
  const points = usePickupPoints(business, token, true, version);
  const [apps, setApps] = useState<App[]>([]);
  const [appsError, setAppsError] = useState(false);
  const [app, setApp] = useState("");
  const [appBusy, setAppBusy] = useState(false);
  const [editing, setEditing] = useState<PickupPoint | null>();
  const [fields, setFields] = useState(blank);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState("");
  const available = points.state === "ready";

  useEffect(() => {
    if (!token || !available) return;
    const controller = new AbortController();
    setAppsError(false);
    fetch("/api/dashboard/apps?action=list", {
      signal: controller.signal,
      cache: "no-store",
      headers: { Authorization: "Bearer " + token, "X-Tiyin-Business": business },
    }).then(async (res) => {
      if (!res.ok) throw Error();
      const data = await res.json() as App[];
      setApps(data.filter(item => !item.legacy));
    }).catch(() => { if (!controller.signal.aborted) setAppsError(true); });
    return () => controller.abort();
  }, [business, token, available]);

  function edit(point: PickupPoint | null) {
    setEditing(point);
    setNotice("");
    setFields(point ? { address: point.address, phone: point.phone, lat: String(point.lat ?? ""), lng: String(point.lng ?? "") } : blank);
  }

  async function save(event: React.FormEvent) {
    event.preventDefault();
    setSaving(true);
    setNotice("");
    const coordinate = (value: string) => value.trim() ? Number(value.trim().replace(",", ".")) : null;
    const lat = coordinate(fields.lat), lng = coordinate(fields.lng);
    try {
      if ((lat === null) !== (lng === null) || (lat !== null && (!Number.isFinite(lat) || Math.abs(lat) > 90)) ||
        (lng !== null && (!Number.isFinite(lng) || Math.abs(lng) > 180))) {
        setNotice("Укажите обе координаты или оставьте оба поля пустыми.");
        return;
      }
      const res = await fetch("/api/dashboard/delivery?resource=pickup-points", {
        method: "PATCH",
        headers: { Authorization: "Bearer " + token, "X-Tiyin-Business": business, "Content-Type": "application/json" },
        body: JSON.stringify({ ...fields, lat, lng, id: editing?.id, revision: editing?.revision }),
      });
      if (!res.ok) {
        const result = await res.json();
        setNotice(result.error || "Не удалось сохранить точку.");
        return;
      }
      setEditing(undefined);
      setNotice("Точка сохранена.");
      reload(previous => previous + 1);
    } catch {
      setNotice("Не удалось сохранить точку.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="tb-stack">
      <h1 className="tb-title">Точки забора</h1>
      {points.state === "loading" && <p role="status">Загружаем точки забора…</p>}
      {points.state === "disabled" && <p role="status">Справочник ещё не подключён.</p>}
      {points.state === "error" && <p role="alert">Не удалось загрузить точки забора.</p>}
      {available && <>
        <Card>
          {points.points.map(point => (
            <MenuRow key={point.id} icon={<MapPin />} title={point.address || "Адрес не указан"}
              description={point.is_default ? "По умолчанию для своей доставки" : point.phone}
              onClick={() => { if (!saving) edit(point); }} />
          ))}
          <MenuRow icon={<Plus />} title="Добавить точку" onClick={() => { if (!saving) edit(null); }} />
        </Card>
        {editing !== undefined && (
          <form className="tb-panel space-y-3" onSubmit={save}>
            <fieldset disabled={saving} className="space-y-3">
              {([
                ["address", "Адрес", 300], ["lat", "Широта", 32],
                ["lng", "Долгота", 32], ["phone", "Контактный телефон", 32],
              ] as const).map(([field, label, maxLength]) => (
                <label className="am-field" key={field}>{label}
                  <input className="ta-input" value={fields[field]} maxLength={maxLength}
                    required={field === "address"} inputMode={field === "phone" ? "tel" : field === "address" ? "text" : "decimal"}
                    onChange={event => setFields({ ...fields, [field]: event.target.value })} />
                </label>
              ))}
              <PrimaryButton type="submit">Сохранить точку</PrimaryButton>
              <button type="button" onClick={() => { setEditing(undefined); setNotice(""); }}>Отмена</button>
            </fieldset>
          </form>
        )}
        {notice && <p role="status">{notice}</p>}
        <label className="am-field">Доставка в витрине
          <select className="ta-input" value={app} disabled={appBusy} onChange={event => setApp(event.target.value)}>
            <option value="">Выберите витрину</option>
            {apps.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
        </label>
        {appsError && <p role="alert">Не удалось загрузить список витрин.</p>}
        {app && <AppManagement key={app} business={business} id={app} section="delivery"
          accessToken={token} pickupVersion={version} done={() => setApp("")} lock={setAppBusy} />}
      </>}
    </div>
  );
}
