import { handleManagedBotEvent } from "@/lib/managedTelegram.server";
import { NextRequest, NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import {
  dispatchCourierForOrder,
  quoteDeliveryForOrder,
} from "@/lib/deliveryEngine";
import {
  handleTelegramConfirmPaymentCallback,
  resolveOrderRecipientChatIds,
  sendTelegramMessage,
} from "@/lib/telegramNotify";

import { courierUuid, verifyTelegramWebhookSecret } from "@/lib/courierTelegramAuth";

export const dynamic = "force-dynamic";

function getNotifyBotToken(): string {
  return (
    process.env.TELEGRAM_NOTIFY_BOT_TOKEN ||
    process.env.TELEGRAM_BOT_TOKEN ||
    ""
  ).trim();
}

async function answerCallback(callbackQueryId: string, text?: string, showAlert = false) {
  const token = getNotifyBotToken();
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

async function isAuthorizedRecipient(businessId: string, chatId: string, actorId: string): Promise<boolean> {
  const admin = getSupabaseAdmin();
  const { data: chan, error } = await admin
    .from("business_channels")
    .select("owner_telegram_chat_id, telegram_order_recipients")
    .eq("business_id", businessId)
    .maybeSingle();

  if (error) throw error;
  const allowed = resolveOrderRecipientChatIds(
    chan?.owner_telegram_chat_id,
    chan?.telegram_order_recipients
  );
  // A configured group may receive notifications, but a human actor must also be authorized.
  return allowed.includes(chatId) &&
    (allowed.includes(actorId) || String(chan?.owner_telegram_chat_id || "").trim() === actorId);
}

export async function POST(req: NextRequest) {
  if (!verifyTelegramWebhookSecret(req.headers.get("x-telegram-bot-api-secret-token"), process.env.TELEGRAM_WEBHOOK_SECRET)) {
    return NextResponse.json({ ok: false }, { status: 403 });
  }

  if (!getNotifyBotToken()) {
    return NextResponse.json({ ok: false }, { status: 503 });
  }

  try {
    const update = await req.json().catch(() => null);
    if (!update || typeof update !== "object" || Array.isArray(update)) {
      return NextResponse.json({ ok: false }, { status: 400 });
    }
    const managed = await handleManagedBotEvent(update, getNotifyBotToken());
    if (managed) return managed;
    const cb = update.callback_query;
    if (typeof cb?.data !== "string" || typeof cb.id !== "string" || !cb.id) {
      return NextResponse.json({ ok: true });
    }

    const [action, orderId, price, ...extra] = cb.data.split(":");
    if (!["confirm_pay", "deliv_quote", "deliv_confirm"].includes(action)) {
      await answerCallback(cb.id, action === "deliv_dismiss" ? "Отменено" : undefined);
      return NextResponse.json({ ok: true });
    }

    const actor = cb.from?.id;
    const chat = cb.message?.chat;
    const confirmedPrice = price === undefined ? undefined : Number(price);
    if (!courierUuid.test(orderId || "") || extra.length ||
        (action === "deliv_confirm"
          ? confirmedPrice === undefined || !Number.isFinite(confirmedPrice) || confirmedPrice <= 0
          : price !== undefined) ||
        !Number.isSafeInteger(actor) || actor <= 0 || cb.from?.is_bot ||
        !Number.isSafeInteger(chat?.id) ||
        !(chat.type === "private" ? chat.id === actor
          : ["group", "supergroup"].includes(chat.type) && chat.id < 0)) {
      await answerCallback(cb.id, "Действие недоступно.", true);
      return NextResponse.json({ ok: true });
    }

    const chatId = String(chat.id);
    const admin = getSupabaseAdmin();
    const { data: order, error } = await admin
      .from("orders")
      .select("id, order_code, business_id, payment_provider, payment_status")
      .eq("id", orderId)
      .maybeSingle();
    if (error) throw error;
    if (!order || !(await isAuthorizedRecipient(order.business_id, chatId, String(actor)))) {
      await answerCallback(cb.id, "Нет прав для управления этим заказом.", true);
      return NextResponse.json({ ok: true });
    }

    if (action === "confirm_pay") {
      await handleTelegramConfirmPaymentCallback({
        callbackQueryId: cb.id,
        chatId: cb.message?.chat?.id || chatId,
        messageId: Number(cb.message?.message_id || 0),
        orderId: order.id,
        businessId: order.business_id,
        currentCaptionOrText: cb.message?.caption || cb.message?.text || "",
        hasMedia: Boolean(cb.message?.photo || cb.message?.document),
      });

      return NextResponse.json({ ok: true });
    }

    if (action === "deliv_quote") {
      await answerCallback(cb.id, "Считаем тариф Яндекс Доставки...");
      try {
        const quote = await quoteDeliveryForOrder(order.id, order.business_id);
        const fmt = (n: number) => new Intl.NumberFormat("ru-RU").format(n);
        const kaspiWarning =
          order.payment_provider === "kaspi" && order.payment_status !== "paid"
            ? `\n⚠️ <b>Внимание:</b> оплата по чеку Kaspi ещё не подтверждена — убедитесь, что деньги поступили.`
            : "";

        await sendTelegramMessage(
          chatId,
          `🚚 <b>Расчёт Яндекс Доставки — заказ ${order.order_code}</b>\n📍 Куда: ${quote.dropoffAddress}\n💰 Тариф Яндекса: <b>${fmt(
            quote.providerPrice
          )} ₸</b> (списывается напрямую с вашего счёта в Яндекс Бизнес)${kaspiWarning}`,
          {
            inline_keyboard: [
              [
                {
                  text: `✅ Вызвать курьера за ${fmt(quote.providerPrice)} ₸`,
                  callback_data: `deliv_confirm:${order.id}:${quote.providerPrice}`,
                },
              ],
              [{ text: "❌ Отмена", callback_data: `deliv_dismiss:${order.id}` }],
            ],
          }
        );
      } catch (err) {
        await sendTelegramMessage(
          chatId,
          `❌ Не удалось рассчитать доставку для ${order.order_code}: ${
            err instanceof Error ? err.message : "Ошибка"
          }`
        );
      }

      return NextResponse.json({ ok: true });
    }

    if (action === "deliv_confirm") {
      await answerCallback(cb.id, "Отправляем заявку в Яндекс Доставку...");
      try {
        const res = await dispatchCourierForOrder({
          orderId: order.id,
          businessId: order.business_id,
          confirmedPrice,
        });

        const fmt = (n: number) => new Intl.NumberFormat("ru-RU").format(n);
        if (res.alreadyExisted) {
          await sendTelegramMessage(
            chatId,
            `ℹ️ По заказу <b>${order.order_code}</b> курьер уже вызван (дубль заблокирован).`
          );
        } else {
          await sendTelegramMessage(
            chatId,
            `⏳ <b>Заявка принята! Ищем курьера для ${order.order_code}</b>\nОриентировочный тариф Яндекса: <b>${fmt(
              res.delivery.provider_price
            )} ₸</b>.\nКак только курьер будет назначен, пришлю имя и ссылку на карту.`
          );
        }
      } catch (err) {
        await sendTelegramMessage(
          chatId,
          `❌ Не удалось вызвать курьера для ${order.order_code}: ${
            err instanceof Error ? err.message : "Ошибка"
          }`
        );
      }

      return NextResponse.json({ ok: true });
    }

    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ ok: false }, { status: 500 });
  }
}
