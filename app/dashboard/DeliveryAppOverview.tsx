"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Card, Metrics, PrimaryButton } from "@/components/business-ui";
import { getSupabaseClient } from "@/lib/supabaseClient";
import { formatKZT } from "@/lib/format";
import { AppManagement, usePickupPoints } from "./AppManagement";

export function DeliveryAppOverview({ business, id, lock, accessToken }: { business: string; id: string; lock: (busy: boolean) => void; accessToken?: string }) {
  const [state, setState] = useState<{ pending: number; active: number; delivered: number; connected: boolean;
    fee: string; minimum: number; free: number; pointId?: string }>();
  const [editing, edit] = useState(false);
  const [version, refresh] = useState(0);
  const [error, setError] = useState(false);
  const points = usePickupPoints(business, accessToken, true, version);
  useEffect(() => {
    const request = new AbortController();
    setError(false);
    void (async () => {
      const token = accessToken || (await getSupabaseClient().auth.getSession()).data.session?.access_token;
      if (!token) throw Error();
      const common = { signal: request.signal, cache: "no-store" as const,
        headers: { Authorization: "Bearer " + token, "X-Tiyin-Business": business } };
      const [settings, orders] = await Promise.all([
        fetch("/api/dashboard/apps?" + new URLSearchParams({ action: "management", id }), common),
        fetch("/api/dashboard/couriers?" + new URLSearchParams({ app: id }), common),
      ]);
      if (!settings.ok) throw Error();
      const model = await settings.json();
      if (model.business !== business || model.id !== id) throw Error();
      const hub = orders.ok ? await orders.json() : {};
      const cfg = { ...model.defaults, ...model.delivery };
      if (!request.signal.aborted) setState({
        pending: hub.overview?.pending ?? 0, active: hub.overview?.active ?? 0, delivered: hub.overview?.delivered ?? 0,
        connected: model.delivery.courier === true,
        fee: cfg.mode === "included" ? "Включена в цену" : formatKZT(Number(cfg.price) || 0),
        minimum: Number(cfg.minimum) || 0, free: Number(cfg.free) || 0, pointId: model.delivery.pickupPoint,
      });
      if (!orders.ok && !request.signal.aborted) setError(true);
    })().catch(() => { if (!request.signal.aborted) setError(true); });
    return () => request.abort();
  }, [business, id, version, accessToken]);

  if (editing) return <AppManagement section="delivery" business={business} id={id} lock={lock} accessToken={accessToken}
    connectCourier={state?.connected === false}
    done={() => { edit(false); refresh(value => value + 1); }} />;
  if (!state && !error) return <p role="status">Проверяем настройки…</p>;
  const point = points.points.find(p => p.id === state?.pointId) ?? points.points.find(p => p.is_default);
  return <Card>
    <h3>TIYIN Доставка</h3>
    <p className="tb-muted">{state?.connected ? "Подключена" : "Доставку можно подключить в настройках"}</p>
    {state?.connected && <>
      {error ? <p role="status">Сводка диспетчерской недоступна.</p> : <Metrics items={[
        { label: "Ожидают", value: state.pending }, { label: "В работе", value: state.active },
        { label: "Доставлено", value: state.delivered },
      ]} />}
      <p>Точка забора · {point?.address || "Точка бизнеса"}</p>
      <p>Доставка · {state.fee}</p>
      {state.free > 0 && <p>Бесплатно от {formatKZT(state.free)}</p>}
      {state.minimum > 0 && <p>Минимальная сумма · {formatKZT(state.minimum)}</p>}
      <Link className="tb-link" href={(accessToken ? "/design-system/delivery-test?" : "/delivery?") + new URLSearchParams({ app: id })}>Открыть диспетчерскую</Link>
    </>}
    <PrimaryButton onClick={() => edit(true)}>{state?.connected ? "Настройки доставки" : "Подключить доставку"}</PrimaryButton>
  </Card>;
}
