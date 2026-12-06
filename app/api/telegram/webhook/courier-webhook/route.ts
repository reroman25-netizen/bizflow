import { NextRequest, NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import {
  advanceOwnCourierDeliveryStatus,
  sendCourierBotMessage,
} from "@/lib/courierDispatch";

import { getCourierBotToken, privateTelegramActor, verifyCourierWebhook } from "@/lib/courierTelegramAuth";

export const dynamic = "force-dynamic";

function getSiteUrl(): string {
  return (process.env.NEXT_PUBLIC_SITE_URL || "https://tiyin.kz")
    .trim()
    .replace(/\/+$/, "");
}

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
    const siteUrl = getSiteUrl();

    // 1. Обработка текстовых сообщений и /start в @tiyin_courier_bot
    const msg = update?.message;
    const msgChatId = privateTelegramActor(msg?.from, msg?.chat);
    const msgText = String(msg?.text || "").trim();

    if (msg && msgChatId) {
      // Bind only through the business-issued invitation.
      if (msgText.startsWith("/start courier_")) {
        const inviteToken = msgText.slice("/start courier_".length).trim();
        if (inviteToken) {
          const { data: candidate, error: lookupError } = await admin
            .from("business_couriers")
            .select("id, business_id, telegram_chat_id")
            .eq("invite_token", inviteToken)
            .eq("is_active", true)
            .maybeSingle();
          if (lookupError) throw lookupError;

          let courier;
          if (candidate && (!candidate.telegram_chat_id || candidate.telegram_chat_id === msgChatId)) {
            const bind = admin.from("business_couriers")
              .update({ telegram_chat_id: msgChatId })
              .eq("id", candidate.id)
              .eq("business_id", candidate.business_id)
              .eq("invite_token", inviteToken)
              .eq("is_active", true);
            const guarded = candidate.telegram_chat_id == null
              ? bind.is("telegram_chat_id", null)
              : bind.eq("telegram_chat_id", candidate.telegram_chat_id);
            const { data, error } = await guarded.select("id, name, invite_token, business_id").maybeSingle();
            if (error) throw error;
            courier = data;
          }
          if (courier) {
            const { data: biz } = await admin
              .from("businesses")
              .select("name, city")
              .eq("id", courier.business_id)
              .maybeSingle();

            const cabinetUrl = `${siteUrl}/courier?invite=${encodeURIComponent(
              courier.invite_token
            )}`;

            await sendCourierBotMessage(
              msgChatId,
              `✅ <b>Привет, ${courier.name}!</b>
Вы подключены как курьер к магазину <b>${
                biz?.name || "TIYIN OS"
              }</b>${biz?.city ? ` (${biz.city})` : ""}.

Новые заказы будут приходить прямо в этот чат. Нажмите кнопку ниже, чтобы открыть карту и начать смену:`,
              siteUrl.startsWith("https://")
                ? {
                    inline_keyboard: [
                      [
                        {
                          text: "🗺 Открыть кабинет курьера",
                          web_app: { url: cabinetUrl },
                        },
                      ],
                    ],
                  }
                : undefined
            );
            return NextResponse.json({ ok: true });
          }
        }
      }

      // 1c. Обычный /start или любое сообщение в @tiyin_courier_bot
      if (msgText.startsWith("/start") || msgText.length > 0) {
        const { data: existingCourier } = await admin
          .from("business_couriers")
          .select("id, name, invite_token, business_id")
          .eq("telegram_chat_id", msgChatId)
          .eq("is_active", true)
          .order("created_at", { ascending: false })
          .limit(1)
          .maybeSingle();

        if (existingCourier) {
          const cabinetUrl = `${siteUrl}/courier?invite=${encodeURIComponent(
            existingCourier.invite_token
          )}`;
          await sendCourierBotMessage(
            msgChatId,
            `🛵 <b>Кабинет курьера · ${existingCourier.name}</b>
Нажмите кнопку ниже, чтобы открыть карту маршрутов, тумблер смены и ваши заказы:`,
            siteUrl.startsWith("https://")
              ? {
                  inline_keyboard: [
                    [
                      {
                        text: "🗺 Открыть кабинет курьера",
                        web_app: { url: cabinetUrl },
                      },
                    ],
                  ],
                }
              : undefined
          );
          return NextResponse.json({ ok: true });
        }

        await sendCourierBotMessage(
          msgChatId,
          `🛵 <b>TIYIN Курьер</b>

Попросите владельца магазина выдать персональную ссылку-приглашение.`,
          { remove_keyboard: true }
        );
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
            const { data: cRow } = await admin
              .from("business_couriers")
              .select("invite_token")
              .eq("id", updated.courier_id)
              .eq("business_id", updated.business_id)
              .eq("is_active", true)
              .eq("telegram_chat_id", cbChatId)
              .maybeSingle();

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

            if (siteUrl.startsWith("https://")) {
              const cabUrl = cRow?.invite_token
                ? `${siteUrl}/courier?invite=${encodeURIComponent(cRow.invite_token)}`
                : `${siteUrl}/courier`;
              nextRows.push([
                {
                  text: "🗺 Открыть карту и навигатор",
                  web_app: { url: cabUrl },
                },
              ]);
            }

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
