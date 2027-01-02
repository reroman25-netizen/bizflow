import { notFound } from "next/navigation";
import { courierUuid as uuid } from "@/lib/courierTelegramAuth";
import { TelegramBotManagement } from "@/app/dashboard/TelegramBotManagement";
import "@/app/dashboard/inbox.css";

export const dynamic = "force-dynamic";

export default async function Page({ params, searchParams }: {
  params: Promise<{ appId: string; botId: string }>;
  searchParams: Promise<{ business?: string; from?: string; section?: string }>;
}) {
  const { appId, botId } = await params;
  const { business, from, section } = await searchParams;
  if (process.env.TIYIN_TELEGRAM_V2 !== "1" || !uuid.test(appId) || !/^\d+$/.test(botId) ||
      !business || !uuid.test(business)) notFound();
  return <TelegramBotManagement appId={appId} botId={botId} businessId={business} workspace={from === "telegram"} fromApps={from === "apps"} initialTab={section === "notifications" || section === "campaigns" ? section : undefined} />;
}
