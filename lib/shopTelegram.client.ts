import { getSupabaseClient } from "./supabaseClient";

export type TelegramShop = {
  id: string; businessId: string; name: string; botId?: number; username?: string; eligible?: boolean;
};

export async function getTelegramWorkspaces(appId?: string, signal?: AbortSignal, bot?: string): Promise<TelegramShop[]> {
  const { data: { session } } = await getSupabaseClient().auth.getSession();
  if (!session) throw new Error("Войдите в кабинет бизнеса.");
  const params = new URLSearchParams({ action: "workspace", ...(appId ? { appId } : {}), ...(bot ? { bot } : {}) });
  const response = await fetch("/api/telegram/managed/settings?" + params, {
    cache: "no-store", signal, headers: { authorization: "Bearer " + session.access_token },
  });
  const value = await response.json();
  if (!response.ok || !Array.isArray(value.shops)) throw new Error(value.error || "Не удалось загрузить данные Telegram.");
  return value.shops;
}
