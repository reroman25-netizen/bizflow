"use client";
import { Loading } from "@/components/ui/Loading";

import { Suspense, useState } from "react";
import { useParams, useSearchParams } from "next/navigation";
import { LiveTrackingView } from "@/components/LiveTrackingView";
import { getSupabaseClient } from "@/lib/supabaseClient";

function TrackingPage() {
  const params = useParams<{ code: string }>();
  const code = typeof params?.code === "string" ? params.code : "";
  const search = useSearchParams();
  const shop = search.get("shop") ?? "";
  const [message, setMessage] = useState("");
  const [version, setVersion] = useState(0);

  async function attach() {
    try {
      const { data } = await getSupabaseClient().auth.getSession();
      if (!data.session) {
        setMessage("Войдите в свой аккаунт, затем откройте эту страницу снова.");
        return;
      }
      const result = await fetch("/api/orders/access", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${data.session.access_token}` },
        body: JSON.stringify({ action: "attach", slug: shop, orderId: code }),
      });
      if (!result.ok) throw Error();
      setMessage("Заказ добавлен в вашу историю этой витрины.");
      setVersion(current => current + 1);
    } catch {
      setMessage("Привязать заказ не удалось. Для привязки используйте код, полученный от магазина.");
    }
  }

  return (
    <>
      <div className="ui-recovery">
      <a href={`/api/orders/access?shop=${encodeURIComponent(shop)}`}>Есть код восстановления</a>
      {shop && <button type="button" onClick={attach}>Добавить восстановленный заказ в аккаунт</button>}
      {message && <p role="status">{message}</p>}
      </div>
      <LiveTrackingView key={version} code={code} shop={shop} />
    </>
  );
}

export default function OrderTrackingPage() {
  return <Suspense fallback={<Loading label="Загружаем заказ…" />}><TrackingPage /></Suspense>;
}
