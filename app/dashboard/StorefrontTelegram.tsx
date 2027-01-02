"use client";

import { useEffect, useEffectEvent, useRef, useState } from "react";
import { Bot, ExternalLink, RefreshCw } from "lucide-react";
import { Card, MenuRow } from "@/components/business-ui";
import { Button } from "@/components/ui/Button";
import { getSupabaseClient } from "@/lib/supabaseClient";

type BotOption = { botId?: number; username: string; active: boolean };
type Options = { managerUsername?: string; managementEnabled?: boolean; bots: BotOption[]; canRecover: boolean; telegramVerified: boolean };
type Action = "status" | "recover" | "connect";
const messages: Record<string, string> = {
  authorization_required: "Войдите в кабинет бизнеса ещё раз.",
  managed_bot_or_storefront_unavailable: "Подключение доступно владельцу опубликованной витрины.",
  telegram_identity_required: "Откройте кабинет из @tiyinapp заново и повторите подключение.",
  provisioning_in_progress: "Бот уже настраивается. Обновите список чуть позже.",
  manager_unavailable: "Сервис @tiyinapp временно недоступен. Повторите позднее.",
  managed_bot_has_other_webhook: "У бота уже настроен другой обработчик. Обратитесь в поддержку TIYIN.",
};

function telegramWebApp() {
  return (window as Window & {
    Telegram?: { WebApp?: { initData?: string; openTelegramLink?: (url: string) => void } };
  }).Telegram?.WebApp;
}

function launchData() {
  return telegramWebApp()?.initData ||
    new URLSearchParams(window.location.hash.slice(1)).get("tgWebAppData") || "";
}

function openTelegram(url: string) {
  const app = telegramWebApp();
  if (app?.openTelegramLink) app.openTelegramLink(url);
  else window.location.assign(url);
}

export function StorefrontTelegram({ business, appId, name, returnToApp = false }: { business: string; appId: string; name: string; returnToApp?: boolean }) {
  const [options, setOptions] = useState<Options | null>(null);
  const [action, setAction] = useState<Action | null>("status");
  const [error, setError] = useState("");
  const [recoveryUrl, setRecoveryUrl] = useState("");
  const requestedLaunchData = useRef<string | null>(null);
  const inFlight = useRef<Action | null>(null);

  async function request(next: Action, botId?: number) {
    if (inFlight.current) return;
    const initData = launchData();
    if (next === "status") requestedLaunchData.current = initData;
    inFlight.current = next;
    setAction(next);
    setError("");
    try {
      const { data: { session } } = await getSupabaseClient().auth.getSession();
      if (!session) throw new Error("authorization_required");
      const endpoint = next === "connect" ? "claim" : "connection";
      const response = await fetch("/api/telegram/managed/" + endpoint, {
        method: "POST",
        headers: { "content-type": "application/json", authorization: "Bearer " + session.access_token },
        body: JSON.stringify({ action: next, businessId: business, appId, botId, initData }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error);
      if (next === "status") setOptions(data);
      if (next === "recover") setRecoveryUrl(data.recoveryUrl);
      if (next === "connect") {
        setRecoveryUrl("");
        setOptions(prev => prev && ({
          ...prev,
          bots: prev.bots.map(bot => bot.botId === botId ? { ...bot, username: data.username, active: true } : bot),
        }));
      }
    } catch (error) {
      setError(messages[error instanceof Error ? error.message : ""] || "Не удалось завершить настройку. Повторите попытку.");
    } finally {
      inFlight.current = null;
      setAction(null);
      if (next === "status" && launchData() !== requestedLaunchData.current) void request("status");
    }
  }

  const refreshLaunch = useEffectEvent(() => {
    if (launchData() !== requestedLaunchData.current) void request("status");
  });
  useEffect(() => {
    const refresh = () => refreshLaunch();
    refresh();
    window.addEventListener("tiyin-telegram-ready", refresh);
    window.addEventListener("hashchange", refresh);
    return () => {
      window.removeEventListener("tiyin-telegram-ready", refresh);
      window.removeEventListener("hashchange", refresh);
    };
  }, []);

  const connected = options?.bots.some(bot => bot.active);
  const manager = options?.managerUsername || "tiyinapp";
  const createUrl = "https://t.me/newbot/" + manager + "?name=" + encodeURIComponent(name);

  return (
    <div className="tb-stack">
      {error && <p role="alert">{error}</p>}
      {action === "status" && !options && <p role="status">Проверяем подключение…</p>}
      {options?.bots.map(bot => (
        <Card key={bot.username.toLowerCase()}>
          {bot.active && options.managementEnabled && bot.botId ? (
            <MenuRow icon={<Bot />} title={"@" + bot.username} description="Управление ботом"
              href={`/business/telegram/${appId}/${bot.botId}?business=${business}${returnToApp ? "&from=apps" : ""}`} />
          ) : bot.active ? (
            <MenuRow icon={<Bot />} title={"@" + bot.username} description="Подключён"
              onClick={() => openTelegram("https://t.me/" + bot.username)} />
          ) : (
            <div className="tb-stack p-3">
              <p>@{bot.username}</p>
              <Button size="sm" loading={action === "connect"} disabled={action !== null || !bot.botId}
                onClick={() => void request("connect", bot.botId)}>Подключить</Button>
            </div>
          )}
        </Card>
      ))}
      {options && !options.telegramVerified && (
        <>
          <p>Не удалось подтвердить данные запуска Telegram. Откройте TIYIN OS заново и вернитесь в эту витрину.</p>
          <Button variant="secondary" rightIcon={<ExternalLink size={16} />}
            onClick={() => openTelegram("https://t.me/" + manager + "?startapp")}>Открыть TIYIN OS</Button>
        </>
      )}
      {options?.telegramVerified && !connected && (
        <>
          {!options.bots.length && <p>Создайте бота в Telegram и вернитесь сюда, чтобы подключить его.</p>}
          <Button disabled={action !== null} onClick={() => openTelegram(createUrl)}>Создать бота</Button>
          {options.canRecover && (
            recoveryUrl ? (
              <Button variant="secondary" disabled={action !== null}
                onClick={() => openTelegram(recoveryUrl)}>Выбрать @TitanTiyinShopBot</Button>
            ) : (
              <Button variant="secondary" loading={action === "recover"} disabled={action !== null}
                onClick={() => void request("recover")}>Восстановить бота Titan</Button>
            )
          )}
        </>
      )}
      <Button variant="ghost" size="sm" leftIcon={<RefreshCw size={16} />}
        loading={action === "status"} disabled={action !== null}
        onClick={() => void request("status")}>Обновить</Button>
    </div>
  );
}
