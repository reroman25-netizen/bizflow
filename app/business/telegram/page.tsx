import { TelegramWorkspace } from "./TelegramWorkspace";
import "@/app/dashboard/inbox.css";

export const dynamic = "force-dynamic";

export default async function Page({ searchParams }: {
  searchParams: Promise<{ app?: string; product?: string; compose?: string; from?: string }>;
}) {
  const { app, product, compose, from } = await searchParams;
  return <TelegramWorkspace appId={app} catalogProduct={product} fromApps={from === "apps"} fromOs={from === "os"} compose={compose === "1"}
    enabled={process.env.TIYIN_TELEGRAM_V2 === "1" && process.env.TIYIN_TELEGRAM_V3 === "1"} />;
}
