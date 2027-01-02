import { telegramSection } from "@/lib/telegramNavigation";
import { TelegramWorkspace } from "./TelegramWorkspace";
import "@/app/dashboard/inbox.css";

export const dynamic = "force-dynamic";

export default async function Page({ searchParams }: {
  searchParams: Promise<{ app?: string; product?: string; compose?: string; from?: string; section?: string; bot?: string }>;
}) {
  const { app, product, compose, from, section, bot } = await searchParams;
  return <TelegramWorkspace appId={app} bot={bot} catalogProduct={product} section={telegramSection(section)} fromApps={from === "apps"} fromOs={from === "os"} compose={compose === "1"}
    enabled={process.env.TIYIN_TELEGRAM_V2 === "1" && process.env.TIYIN_TELEGRAM_V3 === "1"} />;
}
