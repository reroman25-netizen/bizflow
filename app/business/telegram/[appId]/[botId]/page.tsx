import { notFound, redirect } from "next/navigation";
import { courierUuid as uuid } from "@/lib/courierTelegramAuth";
import { telegramSection, telegramWorkspaceHref } from "@/lib/telegramNavigation";

export default async function Page({ params, searchParams }: {
  params: Promise<{ appId: string; botId: string }>;
  searchParams: Promise<{ from?: string; section?: string }>;
}) {
  const { appId, botId } = await params;
  const { from, section } = await searchParams;
  if (!uuid.test(appId) || !/^[1-9]\d{0,15}$/.test(botId)) notFound();
  redirect(telegramWorkspaceHref(appId, from === "apps" || from === "os" ? from : undefined, {
    section: telegramSection(section) ?? "bot", bot: botId,
  }));
}
