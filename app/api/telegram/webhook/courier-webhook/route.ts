import { NextRequest, NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import {
  advanceOwnCourierDeliveryStatus,
  sendCourierBotMessage,
} from "@/lib/courierDispatch";

import { courierCabinetUrl, courierConfirmationCode, courierHash, getCourierBotToken, privateTelegramActor, verifyCourierWebhook } from "@/lib/courierTelegramAuth";

export const dynamic = "force-dynamic";

async function answerCourierCallback(
  callbackQueryId: string,
  text?: string,
  showAlert = false
) {
  const token = getCourierBotToken();
  if (!token || !callbackQueryId) return;
  await fetch(`https://api.telegram.org/bot${token}/answerCallbackQuery`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      callback_query_id: callbackQueryId,
      text: text || undefined,
      show_alert: showAlert,
    }),
  }).catch(() => {});
}

export async function POST(req: NextRequest) {
  if (!verifyCourierWebhook(req.headers.get("x-telegram-bot-api-secret-token"))) {
    return NextResponse.json({ ok: false }, { status: 403 });
  }
  if (!getCourierBotToken()) {
    return NextResponse.json({ ok: false }, { status: 503 });
  }
  try {
    const update = await req.json().catch(() => null);
    if (!update || typeof update !== "object" || Array.isArray(update)) {
      return NextResponse.json({ ok: false }, { status: 400 });
    }
    const admin = getSupabaseAdmin();

    // 1. Обработка текстовых сообщений и /start в @tiyin_courier_bot
    const msg = update?.message;
    const msgChatId = privateTelegramActor(msg?.from, msg?.chat);
    const msgText = String(msg?.text || "").trim();

    if (msg && msgChatId) {
      if (msgText.startsWith("/start courier_")) {
        const invitation = msgText.slice("/start courier_".length).trim();
        if (/^[A-Za-z0-9_-]{32}$/.test(invitation)) {
          const code = courierConfirmationCode(invitation, msgChatId);
          const { data: claim, error } = await admin.rpc("claim_courier_invite", {
            p_invite_hash: courierHash(invitation),
            p_telegram_id: msgChatId,
            p_confirmation_hash: courierHash(code),
          }).maybeSingle();
          if (error) throw error;
          if (claim) {
            const sent = await sendCourierBotMessage(msgChatId,
              `Передайте владельцу магазина код <code>${code}</code> по знакомому каналу связи. Кабинет откроется после подтверждения владельцем.`);
            if (!sent) return NextResponse.json({ ok: false }, { status: 503 });
            return NextResponse.json({ ok: true });
          }
        }
        await sendCourierBotMessage(msgChatId, "Приглашение недоступно. Попросите владельца магазина проверить его или выдать новое.");
        return NextResponse.json({ ok: true });
      }

      if (msgText) {
        const { data: profiles, error } = await admin.from("business_couriers")
          .select("id, name, businesses(name)")
          .eq("telegram_chat_id", msgChatId)
          .eq("is_active", true)
          .not("courier_verified_at", "is", null)
          .order("created_at", { ascending: false })
          .limit(20);
        if (error) throw error;
        if (profiles?.length) {
          const buttons = profiles.map(profile => {
            const business = profile.businesses as unknown as { name?: string } | null;
            return [{ text: business?.name || profile.name, web_app: { url: courierCabinetUrl(profile.id) } }];
          });
          await sendCourierBotMessage(msgChatId, "Выберите кабинет курьера.", { inline_keyboard: buttons });
        } else {
          await sendCourierBotMessage(msgChatId, "Попросите владельца магазина выдать персональное приглашение или подтвердить привязку.");
        }
        return NextResponse.json({ ok: true });
      }
    }

    // 2. Обработка нажатий кнопок под заказом в @tiyin_courier_bot
    const cb = update?.callback_query;
    if (!cb?.data) {
      return NextResponse.json({ ok: true });
    }

    const data = String(cb.data);
    const cbChatId = privateTelegramActor(cb.from, cb.message?.chat);
    if (!cbChatId) return NextResponse.json({ ok: true });
    const cbMsgId = Number(cb.message?.message_id || 0);

    if (data.startsWith("courier_act:")) {
      const parts = data.split(":");
      const act = parts[1] as "accept" | "pickup" | "deliver";
      const deliveryId = parts[2] || "";

      if (deliveryId && ["accept", "pickup", "deliver"].includes(act)) {
        try {
          const updated = await advanceOwnCourierDeliveryStatus({
            deliveryId,
            action: act,
            actor: { telegramUserId: cbChatId },
          });

          await answerCourierCallback(
            cb.id,
            act === "accept"
              ? "✅ Заказ принят!"
              : act === "pickup"
              ? "📦 Отмечено: забрал заказ"
              : "🏁 Доставка завершена!"
          );

          // Обновляем кнопку под сообщением в боте на следующий шаг
          const token = getCourierBotToken();
          if (token && cbChatId && cbMsgId && updated?.courier_id) {
            const nextRows: Record<string, unknown>[][] = [];
            if (act === "accept") {
              nextRows.push([
                {
                  text: "📦 Забрал заказ в магазине",
                  callback_data: `courier_act:pickup:${deliveryId}`,
                },
              ]);
            } else if (act === "pickup") {
              nextRows.push([
                {
                  text: "🏁 Передал покупателю",
                  callback_data: `courier_act:deliver:${deliveryId}`,
                },
              ]);
            }

            nextRows.push([{
              text: "🗺 Открыть карту и навигатор",
              web_app: { url: courierCabinetUrl(updated.courier_id) },
            }]);

            await fetch(
              `https://api.telegram.org/bot${token}/editMessageReplyMarkup`,
              {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  chat_id: cbChatId,
                  message_id: cbMsgId,
                  reply_markup: { inline_keyboard: nextRows },
                }),
              }
            ).catch(() => {});
          }
        } catch {
          await answerCourierCallback(
            cb.id,
            "Не удалось изменить статус. Проверьте назначение и текущий этап доставки.",
            true
          );
        }
      }
      return NextResponse.json({ ok: true });
    }

    await answerCourierCallback(cb.id);
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ ok: false }, { status: 500 });
  }
}
