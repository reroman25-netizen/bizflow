"use client";

import { useEffect, useEffectEvent, useRef, useState } from "react";
import { Bot, ExternalLink, RefreshCw } from "lucide-react";
import { Card, MenuRow } from "@/components/business-ui";
import { Button } from "@/components/ui/Button";
import { getSupabaseClient } from "@/lib/supabaseClient";
import { openTelegram, telegramLaunchData } from "@/lib/telegramLaunch.client";
import type { TelegramOrigin } from "@/lib/telegramNavigation";

type BotOption = { botId?: number; username: string; active: boolean };
type Options = { managerUsername?: string; bots: BotOption[]; canRecover: boolean; telegramVerified: boolean;
  launchState?: "missing" | "expired" | "invalid" | "verified" };
type Action = "status" | "recover" | "connect";
const messages: Record<string, string> = {
  authorization_required: "Войдите в TIYIN ID, затем обновите подключения.",
  managed_bot_or_storefront_unavailable: "Подключение доступно владельцу опубликованного приложения.",
  telegram_identity_required: "Обновите запуск TIYIN OS в Telegram и повторите подключение.",
  provisioning_in_progress: "Бот уже настраивается. Обновите список чуть позже.",
  manager_unavailable: "Управляющий бот временно недоступен.",
  managed_bot_has_other_webhook: "У бота уже настроен другой обработчик. Обратитесь в поддержку TIYIN.",
};
const launchMessages = {
  expired: "Данные запуска Telegram устарели. Откройте это приложение в Telegram заново.",
  invalid: "Telegram не подтвердил этот запуск. Откройте приложение через бота TIYIN OS.",
  missing: "Откройте TIYIN OS в Telegram, чтобы создать или выбрать бота.",
  verified: "",
};

export function StorefrontTelegram({ business, appId, name, from, onConnected }: {
  business: string; appId: string; name: string; from?: TelegramOrigin; onConnected: () => Promise<void>;
}) {
  const [options, setOptions] = useState<Options | null>(null);
  const [action, setAction] = useState<Action | null>("status");
  const [error, setError] = useState("");
  const [existing, setExisting] = useState(false);
  const [recoveryUrl, setRecoveryUrl] = useState("");
  const requestedLaunchData = useRef<string | null>(null);
  const inFlight = useRef(false);

  async function request(next: Action, botId?: number) {
    if (inFlight.current) return;
    const initData = telegramLaunchData();
    if (next === "status") requestedLaunchData.current = initData;
    inFlight.current = true;
    setAction(next);
    setError("");
    try {
      const { data: { session } } = await getSupabaseClient().auth.getSession();
      if (!session) throw new Error("authorization_required");
      const endpoint = next === "connect" ? "claim" : "connection";
      const response = await fetch("/api/telegram/managed/" + endpoint, {
        method: "POST", cache: "no-store",
        headers: { "content-type": "application/json", authorization: "Bearer " + session.access_token },
        body: JSON.stringify({ action: next, businessId: business, appId, botId, initData }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error);
      if (next === "status") {
        setOptions(data);
        if (data.bots.some((bot: BotOption) => bot.active)) await onConnected();
      }
      if (next === "recover") setRecoveryUrl(data.recoveryUrl);
      if (next === "connect") await onConnected();
    } catch (error) {
      const message = error instanceof Error ? error.message : "";
      setError(messages[message] || "Не удалось завершить настройку. Обновите подключения.");
      if (message === "telegram_identity_required") {
        setOptions(previous => previous && { ...previous, telegramVerified: false, launchState: "invalid" });
      }
    } finally {
      inFlight.current = false;
      setAction(null);
      if (next === "status" && telegramLaunchData() !== requestedLaunchData.current) void request("status");
    }
  }

  const refresh = useEffectEvent((force: boolean) => {
    if (force || telegramLaunchData() !== requestedLaunchData.current) void request("status");
  });
  useEffect(() => {
    const launch = () => refresh(false);
    const returned = () => { if (!document.hidden) refresh(true); };
    launch();
    window.addEventListener("tiyin-telegram-ready", launch);
    window.addEventListener("hashchange", launch);
    window.addEventListener("pageshow", returned);
    document.addEventListener("visibilitychange", returned);
    return () => {
      window.removeEventListener("tiyin-telegram-ready", launch);
      window.removeEventListener("hashchange", launch);
      window.removeEventListener("pageshow", returned);
      document.removeEventListener("visibilitychange", returned);
    };
  }, []);

  const manager = options?.managerUsername || "tiyinapp";
  const launchUrl = `https://t.me/${manager}?startapp=manage_${appId}_${from ?? "telegram"}`;
  const createUrl = "https://t.me/newbot/" + manager + "?name=" + encodeURIComponent(name);
  const pending = options?.bots.filter(bot => !bot.active) ?? [];
  const verified = options?.telegramVerified === true;

  return <Card><div className="tb-stack">
    {error && <p role="alert">{error}</p>}
    {!options && action === "status" && <p role="status">Проверяем подключение…</p>}
    {options && <>
      <Button fullWidth disabled={action !== null} onClick={() => openTelegram(verified ? createUrl : launchUrl)}>
        Создать Mini App
      </Button>
      <Button fullWidth variant="ghost" disabled={action !== null} aria-expanded={existing}
        onClick={() => setExisting(value => !value)}>У меня уже есть бот</Button>
      {!verified && <p className="tb-muted text-sm">{launchMessages[options.launchState ?? "missing"]}</p>}
      {(existing || pending.length > 0) && <>
        {!verified ? <MenuRow icon={<ExternalLink />} title="Открыть TIYIN OS в Telegram" onClick={() => openTelegram(launchUrl)} /> :
          <>
            {pending.map(bot => <MenuRow key={bot.botId ?? bot.username} icon={<Bot />} title={"@" + bot.username}
              description={action === "connect" ? "Подключаем…" : "Подключить к приложению"}
              onClick={() => { if (bot.botId) void request("connect", bot.botId); }} />)}
            {!pending.length && <p className="tb-muted text-sm">Доступных управляемых ботов пока нет. Создайте бота через TIYIN OS или обновите список после создания.</p>}
            {options.canRecover && (recoveryUrl
              ? <Button variant="secondary" disabled={action !== null} onClick={() => openTelegram(recoveryUrl)}>Выбрать @TitanTiyinShopBot</Button>
              : <Button variant="secondary" loading={action === "recover"} disabled={action !== null}
                onClick={() => void request("recover")}>Восстановить бота Titan</Button>)}
          </>}
      </>}
    </>}
    <Button variant="ghost" size="sm" leftIcon={<RefreshCw size={16} />} loading={action === "status"}
      disabled={action !== null} onClick={() => void request("status")}>Обновить подключения</Button>
  </div></Card>;
}
