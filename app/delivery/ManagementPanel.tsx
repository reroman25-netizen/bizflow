"use client";

import { useEffect, useRef, useState } from "react";
import { Plus, Settings } from "lucide-react";
import { appSettingsRequest, type AppSettings } from "@/app/dashboard/AppManagement";
import { ownDeliveryTerms } from "@/lib/ownDeliveryPricing.cjs";
import { formatKZT } from "@/lib/format";
import { useScreenPosition } from "@/components/ui/Navigation";
import { DeliveryAppLogo, DeliverySettingsForm, appDeliveryConnected, type DeliveryAppIdentity } from "./DeliverySettingsForm";

export function ManagementPanel({ apps, logos, business, token, lock, changed, notify, refreshVersion, setHeaderBack }: {
  apps: { id: string; name: string }[]; logos: Record<string, string>; business: string; token: string;
  setHeaderBack: (handler?: () => void) => void;
  lock: (busy: boolean) => void; changed: () => void; notify: (message: string) => void; refreshVersion: number;
}) {
  const [settings, setSettings] = useState<Record<string, AppSettings>>();
  const [error, setError] = useState(false);
  const [request, refresh] = useState(0);
  const [editing, edit] = useState<(DeliveryAppIdentity & { connecting: boolean })>();
  const scroll = useRef(0);
  const destination = useScreenPosition(editing?.id ?? "list");
  const ids = apps.map(app => app.id).join(",");

  useEffect(() => {
    if (!business || !token) return;
    const controller = new AbortController();
    const list = ids ? ids.split(",") : [];
    setError(false);
    void (async () => {
      const entries: [string, AppSettings][] = [];
      for (let offset = 0; offset < list.length; offset += 6) {
        entries.push(...await Promise.all(list.slice(offset, offset + 6).map(async id =>
          [id, await appSettingsRequest(business, id, token, { signal: controller.signal })] as [string, AppSettings])));
      }
      if (!controller.signal.aborted) setSettings(Object.fromEntries(entries));
    })().catch(() => { if (!controller.signal.aborted) setError(true); });
    return () => controller.abort();
  }, [business, token, ids, refreshVersion, request]);

  function open(app: { id: string; name: string }, connecting: boolean) {
    scroll.current = window.scrollY;
    destination.current = 0;
    edit({ ...app, logoUrl: logos[app.id], connecting });
  }

  function close() {
    destination.current = scroll.current;
    edit(undefined);
  }

  if (editing) return <DeliverySettingsForm key={editing.id} app={{ ...editing, logoUrl: logos[editing.id] }}
    business={business} token={token} connecting={editing.connecting} close={close} lock={lock} setHeaderBack={setHeaderBack}
    saved={result => {
      setSettings(previous => ({ ...previous, [result.id]: result }));
      changed();
      notify("Настройки доставки сохранены");
      close();
    }} />;

  const known = apps.filter(app => settings?.[app.id]);
  const connected = known.filter(app => appDeliveryConnected(settings![app.id].delivery));
  const available = known.filter(app => !appDeliveryConnected(settings![app.id].delivery));
  return <div className="dm-screen dm-list">
    {error && <div className="dm-card" role="alert">
      <p>Не удалось загрузить настройки приложений.</p>
      <button type="button" className="dm-button" onClick={() => refresh(value => value + 1)}>Повторить</button>
    </div>}
    {!settings && !error && token && <p className="dm-muted" role="status">Загружаем приложения…</p>}
    <section aria-labelledby="dm-connected">
      <h2 id="dm-connected">Подключённые приложения</h2>
      {settings && !connected.length && <p className="dm-card dm-muted">Нет подключённых приложений</p>}
      {connected.map(app => {
        const model = settings![app.id];
        const terms = ownDeliveryTerms(model.defaults, model.delivery);
        const courier = model.delivery.courier === true;
        return <article className="dm-card dm-connected" key={app.id}>
          <div className="dm-row">
            <DeliveryAppLogo name={model.name} logoUrl={logos[app.id]} />
            <div className="dm-grow"><strong>{model.name}</strong><p className="dm-status">Подключено</p></div>
            <button type="button" className="dm-button" aria-label={`Настройки: ${model.name}`} onClick={() => open(app, false)}>
              <Settings size={15} /><span>Настройки</span>
            </button>
          </div>
          {courier && <div className="dm-tariffs">
            <div><span className="dm-muted">Доставка</span><strong>
              {terms.mode === "included" ? "Включена в цену" : formatKZT(Number(terms.price) || 0)}
            </strong></div>
            {terms.mode !== "included" && Number(terms.free) > 0 && <div>
              <span className="dm-muted">Бесплатно от</span><strong>{formatKZT(Number(terms.free))}</strong>
            </div>}
          </div>}
          <div className="dm-chips">
            {model.delivery.pickup === true && <span>Самовывоз</span>}
            {courier && <span className="dm-chip-own">Свой курьер</span>}
          </div>
        </article>;
      })}
    </section>
    <section aria-labelledby="dm-available">
      <h2 id="dm-available">Доступные приложения</h2>
      {settings && <div className="dm-card dm-available">
        {!available.length && <p className="dm-muted">{known.length ? "Все приложения подключены" : "Нет доступных приложений"}</p>}
        {available.map(app => <div className="dm-row" key={app.id}>
          <DeliveryAppLogo name={settings![app.id].name} logoUrl={logos[app.id]} />
          <div className="dm-grow"><strong>{settings![app.id].name}</strong><p className="dm-muted">Не подключено</p></div>
          <button type="button" className="dm-plus" aria-label={`Подключить ${settings![app.id].name}`} onClick={() => open(app, true)}>
            <Plus size={21} />
          </button>
        </div>)}
      </div>}
    </section>
  </div>;
}
