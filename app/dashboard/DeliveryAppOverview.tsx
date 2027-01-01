"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Truck } from "lucide-react";
import { Card, MenuRow, Metrics, PrimaryButton } from "@/components/business-ui";
import { getSupabaseClient } from "@/lib/supabaseClient";
import { formatKZT } from "@/lib/format";
import { ownDeliveryTerms } from "@/lib/ownDeliveryPricing.cjs";
import { DeliverySettingsForm, appDeliveryConnected } from "@/app/delivery/DeliverySettingsForm";
import { AppManagement, appSettingsRequest, type AppSettings } from "./AppManagement";

export function DeliveryAppOverview({ business, id, lock, accessToken }: { business: string; id: string; lock: (busy: boolean) => void; accessToken?: string }) {
  const [model, setModel] = useState<AppSettings>();
  const [counts, setCounts] = useState<{ pending: number; active: number; delivered: number }>();
  const [logoUrl, setLogoUrl] = useState<string>();
  const [editing, edit] = useState<"own" | "yandex">();
  const [version, refresh] = useState(0);
  const [error, setError] = useState(false);
  const [working, setWorking] = useState(false);
  useEffect(() => {
    const request = new AbortController();
    setError(false);
    void (async () => {
      const token = accessToken || (await getSupabaseClient().auth.getSession()).data.session?.access_token;
      if (!token) throw Error();
      const common = { signal: request.signal, cache: "no-store" as const,
        headers: { Authorization: "Bearer " + token, "X-Tiyin-Business": business } };
      const data = await appSettingsRequest(business, id, token, { signal: request.signal, point: true });
      if (request.signal.aborted) return;
      setModel(data);
      if (data.delivery.courier === true) {
        void fetch("/api/dashboard/couriers?" + new URLSearchParams({ app: id }), common)
          .then(async result => {
            if (!result.ok) throw Error();
            const hub = await result.json();
            if (!request.signal.aborted) setCounts(hub.overview);
          }).catch(() => { if (!request.signal.aborted) setCounts(undefined); });
      }
      void fetch("/api/dashboard/apps?action=list&logos=1", common).then(async result => {
        if (!result.ok) return;
        const list = await result.json();
        if (!request.signal.aborted && Array.isArray(list)) {
          setLogoUrl(list.find(row => row.id === id && row.business === business)?.logoUrl);
        }
      }).catch(() => {});
    })().catch(() => { if (!request.signal.aborted) setError(true); });
    return () => request.abort();
  }, [business, id, version, accessToken]);

  const close = () => edit(undefined);
  const refreshed = () => { close(); refresh(value => value + 1); };
  const lockAll = (busy: boolean) => { setWorking(busy); lock(busy); };
  const connected = Boolean(model && appDeliveryConnected(model.delivery));
  if (editing === "own" && model) return <DeliverySettingsForm app={{ id, name: model.name, logoUrl }} business={business}
    token={accessToken} connecting={!connected} lock={lockAll} close={close} saved={data => { setModel(data); refreshed(); }} />;
  if (editing === "yandex") return <>
    <button type="button" className="tb-link" disabled={working} onClick={close}>Назад</button>
    <AppManagement section="delivery" business={business} id={id} lock={lockAll} accessToken={accessToken} done={refreshed} />
  </>;
  if (!model) return error ? <p role="alert">Настройки доставки недоступны</p> : <p role="status">Проверяем настройки…</p>;
  const cfg = ownDeliveryTerms(model.defaults, model.delivery);
  const courier = model.delivery.courier === true;
  return <Card>
    <h3>TIYIN Доставка</h3>
    <p className="tb-muted">{connected ? "Подключена" : "Доставку можно подключить в настройках"}</p>
    {connected && <>
      {courier && (counts ? <Metrics items={[
        { label: "Ожидают", value: counts.pending }, { label: "В работе", value: counts.active },
        { label: "Доставлено", value: counts.delivered },
      ]} /> : <p className="tb-muted">Сводка диспетчерской недоступна.</p>)}
      <p>Точка забора · {model.deliveryPoint?.pickup?.address || "Точка бизнеса"}</p>
      {courier && <>
        <p>Доставка · {cfg.mode === "included" ? "Включена в цену" : formatKZT(Number(cfg.price) || 0)}</p>
        {cfg.mode !== "included" && Number(cfg.free) > 0 && <p>Бесплатно от {formatKZT(Number(cfg.free))}</p>}
        {Number(cfg.minimum) > 0 && <p>Минимальная сумма · {formatKZT(Number(cfg.minimum))}</p>}
        <Link className="tb-link" href={(accessToken ? "/design-system/delivery-test?" : "/delivery?") + new URLSearchParams({ app: id })}>Открыть диспетчерскую</Link>
      </>}
    </>}
    <PrimaryButton onClick={() => edit("own")}>{connected ? "Настройки доставки" : "Подключить доставку"}</PrimaryButton>
    <MenuRow icon={<Truck />} title="Яндекс Доставка" onClick={() => edit("yandex")} />
  </Card>;
}
