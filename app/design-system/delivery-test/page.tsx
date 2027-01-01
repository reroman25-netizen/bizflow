import { notFound } from "next/navigation";
import Dispatcher from "@/app/delivery/Dispatcher";
import { TelegramInsets } from "@/app/business/os/TelegramInsets";
import StandApp from "./StandApp";

export default async function DeliveryTestPage({ searchParams }: {
  searchParams: Promise<{ app?: string; business?: string; view?: string }>;
}) {
  if (process.env.NODE_ENV !== "development" || process.env.TIYIN_DELIVERY_STAND !== "1" ||
    process.env.SUPABASE_INTERNAL_URL !== "http://127.0.0.1:3191") notFound();
  const params = await searchParams;
  const second = params.business === "2";
  const business = second ? "10000000-0000-4000-8000-000000000002" : "10000000-0000-4000-8000-000000000001";
  const token = second ? "delivery-stand-owner-2" : "delivery-stand-owner-1";
  const app = typeof params.app === "string" && /^[a-f0-9-]{36}$/i.test(params.app) ? params.app : "";
  return <>
    <div className="flex flex-wrap gap-4 bg-tiyin-bg px-4 py-2 text-xs">
      <a className="text-blue-700" href="/design-system/delivery-test">Стенд · Titan (2 витрины)</a>
      <a className="text-blue-700" href="/design-system/delivery-test?business=2">Другой бизнес (1 витрина)</a>
      {!second && <a className="text-blue-700" href="/design-system/delivery-test?view=app&app=30000000-0000-4000-8000-000000000001">Управление Titan Oil</a>}
    </div>
    {params.view === "app" && app ? <StandApp business={business} app={app} token={token} /> :
      <TelegramInsets workspace><Dispatcher key={token} initialApp={app} standToken={token} /></TelegramInsets>}
  </>;
}
