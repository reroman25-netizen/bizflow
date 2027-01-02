import { TelegramWorkspace } from "./TelegramWorkspace";
import "@/app/dashboard/inbox.css";

export const dynamic = "force-dynamic";

export default async function Page({ searchParams }: {
  searchParams: Promise<{ app?: string; product?: string; compose?: string }>;
}) {
  const { app, product, compose } = await searchParams;
  return <TelegramWorkspace appId={app} catalogProduct={product} compose={compose === "1"}
    enabled={process.env.TIYIN_TELEGRAM_V2 === "1" && process.env.TIYIN_TELEGRAM_V3 === "1"} />;
}
