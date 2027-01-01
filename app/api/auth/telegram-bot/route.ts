import { handleManagedBotEvent } from "@/lib/managedTelegram.server";
import { NextRequest } from "next/server";
import {
  privateTelegramActor,
  verifyTelegramWebhookSecret,
} from "@/lib/courierTelegramAuth";
import { issue } from "@/lib/telegramLinkStore";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";

export async function POST(req: NextRequest) {
  const token = process.env.TELEGRAM_AUTH_BOT_TOKEN;
  if (
    !token ||
    !verifyTelegramWebhookSecret(
      req.headers.get("x-telegram-bot-api-secret-token"),
      process.env.TIYIN_ID_WEBHOOK_SECRET,
    )
  )
    return new Response(null, { status: 403 });
  try {
    const update = await req.json();
    const managed = await handleManagedBotEvent(update, token.trim());
    if (managed) return managed;
    const { message: m } = update;
    const actor = privateTelegramActor(m?.from, m?.chat);
    const id = String(m?.text || "").match(/^\/start id_([a-f0-9]{48})$/)?.[1];
    if (actor && id && Math.abs(Date.now() / 1000 - Number(m.date)) < 180) {
      const item = await issue(getSupabaseAdmin(), id, actor);
      if (item) {
        const action =
          item.purpose === "link"
            ? "Привязка Telegram"
            : item.purpose === "register"
              ? "Регистрация"
              : "Вход";
        const sent = await fetch(
          "https://api.telegram.org/bot" + token + "/sendMessage",
          {
            method: "POST",
            redirect: "error",
            cache: "no-store",
            signal: AbortSignal.timeout(6000),
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              chat_id: actor,
              protect_content: true,
              text:
                action +
                " · TIYIN ID\nКод " +
                item.code +
                " действует до 3 минут. Введите его только в том окне, где начали операцию. Никому не сообщайте код. Если вы не запрашивали его, ничего не делайте.",
            }),
          },
        );
        if (!sent.ok) return new Response(null, { status: 502 });
      }
    }
    return Response.json({ ok: true });
  } catch {
    return new Response(null, { status: 503 });
  }
}
