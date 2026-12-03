import { NextRequest, NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import {
  dispatchCourierForOrder,
  quoteDeliveryForOrder,
} from "@/lib/deliveryEngine";
import { advanceOwnCourierDeliveryStatus } from "@/lib/courierDispatch";
import {
  ensureTelegramWebhookRegistered,
  handleTelegramConfirmPaymentCallback,
  resolveOrderRecipientChatIds,
  sendTelegramMessage,
} from "@/lib/telegramNotify";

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

async function isAuthorizedRecipient(businessId: string, chatId: string): Promise<boolean> {
  const admin = getSupabaseAdmin();
  const { data: chan } = await admin
    .from("business_channels")
    .select("owner_telegram_chat_id, telegram_order_recipients")
    .eq("business_id", businessId)
    .maybeSingle();

  const allowed = resolveOrderRecipientChatIds(
    chan?.owner_telegram_chat_id,
    chan?.telegram_order_recipients
  );
  return allowed.includes(String(chatId));
}

export async function GET() {
  const res = await ensureTelegramWebhookRegistered();
  return NextResponse.json(res);
}

export async function POST(req: NextRequest) {
  try {
    const expectedSecret = (process.env.TELEGRAM_WEBHOOK_SECRET || "").trim();
    if (expectedSecret) {
      const headerSecret = req.headers.get("x-telegram-bot-api-secret-token") || "";
      if (headerSecret !== expectedSecret) {
        return NextResponse.json({ ok: false }, { status: 403 });
      }
    }

    const update = await req.json();

    // Поддержка глубокой ссылки /start courier_<invite_token> для привязки курьера к боту
    const msgText = String(update?.message?.text || "").trim();
    const msgChatId = String(update?.message?.chat?.id || "").trim();
    if (msgText.startsWith("/start courier_") && msgChatId) {
      const tokenPart = msgText.slice("/start courier_".length).trim();
      if (tokenPart) {
        const admin = getSupabaseAdmin();
        const { data: courier } = await admin
          .from("business_couriers")
          .select("id, name, invite_token")
          .eq("invite_token", tokenPart)
          .maybeSingle();
        if (courier) {
          await admin
            .from("business_couriers")
            .update({ telegram_chat_id: msgChatId })
            .eq("id", courier.id);
          const siteUrl = (process.env.NEXT_PUBLIC_SITE_URL || "https://tiyin.kz").replace(/\/+$/, "");
          await sendTelegramMessage(
            msgChatId,
            `✅ <b>Добро пожаловать, ${courier.name}!</b>\nВаш Telegram привязан к кабинету курьера TIYIN OS. Новые заказы будут приходить сюда мгновенно.`,
            siteUrl.startsWith("https://")
              ? {
                  inline_keyboard: [
                    [
                      {
                        text: "🗺 Открыть кабинет курьера",
                        web_app: { url: `${siteUrl}/courier?invite=${encodeURIComponent(courier.invite_token)}` },
                      },
                    ],
                  ],
                }
              : undefined
          );
        }
      }
      return NextResponse.json({ ok: true });
    }

    const cb = update?.callback_query;
    if (!cb?.data) {
      return NextResponse.json({ ok: true });
    }

    const chatId = String(cb.message?.chat?.id || cb.from?.id || "").trim();
    const data = String(cb.data);
    const admin = getSupabaseAdmin();

    if (data.startsWith("courier_act:")) {
      const parts = data.split(":");
      const act = parts[1] as "accept" | "pickup" | "deliver";
      const deliveryId = parts[2] || "";
      if (deliveryId && ["accept", "pickup", "deliver"].includes(act)) {
        try {
          await advanceOwnCourierDeliveryStatus({
            deliveryId,
            action: act,
          });
          await answerCallback(
            cb.id,
            act === "accept"
              ? "✅ Заказ принят!"
              : act === "pickup"
              ? "📦 Отмечено: заказ забран"
              : "🏁 Доставка завершена!"
          );
        } catch (err) {
          await answerCallback(
            cb.id,
            err instanceof Error ? err.message : "Ошибка обновления",
            true
          );
        }
      }
      return NextResponse.json({ ok: true });
    }

    if (data.startsWith("confirm_pay:")) {
      const orderId = data.slice("confirm_pay:".length).trim();

      const { data: order } = await admin
        .from("orders")
        .select("id, business_id")
        .eq("id", orderId)
        .maybeSingle();

      if (!order || !chatId || !(await isAuthorizedRecipient(order.business_id, chatId))) {
        await answerCallback(cb.id, "⛔ Нет прав для подтверждения оплаты", true);
        return NextResponse.json({ ok: true });
      }

      await handleTelegramConfirmPaymentCallback({
        callbackQueryId: cb.id,
        chatId: cb.message?.chat?.id || chatId,
        messageId: Number(cb.message?.message_id || 0),
        orderId: order.id,
        currentCaptionOrText: cb.message?.caption || cb.message?.text || "",
        hasMedia: Boolean(cb.message?.photo || cb.message?.document),
      });

      return NextResponse.json({ ok: true });
    }

    if (data.startsWith("deliv_quote:")) {
      const orderId = data.slice("deliv_quote:".length).trim();
      await answerCallback(cb.id, "Считаем тариф Яндекс Доставки...");

      const { data: order } = await admin
        .from("orders")
        .select("id, order_code, business_id, payment_provider, payment_status")
        .eq("id", orderId)
        .maybeSingle();

      if (!order || !chatId || !(await isAuthorizedRecipient(order.business_id, chatId))) {
        if (chatId) {
          await sendTelegramMessage(chatId, "⛔ Нет прав для управления этим заказом.");
        }
        return NextResponse.json({ ok: true });
      }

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

    if (data.startsWith("deliv_confirm:")) {
      const parts = data.split(":");
      const orderId = parts[1] || "";
      const confirmedPrice = Number(parts[2] || 0) || undefined;

      await answerCallback(cb.id, "Отправляем заявку в Яндекс Доставку...");

      const { data: order } = await admin
        .from("orders")
        .select("id, order_code, business_id")
        .eq("id", orderId)
        .maybeSingle();

      if (!order || !chatId || !(await isAuthorizedRecipient(order.business_id, chatId))) {
        if (chatId) {
          await sendTelegramMessage(chatId, "⛔ Нет прав для управления этим заказом.");
        }
        return NextResponse.json({ ok: true });
      }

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

    if (data.startsWith("deliv_dismiss:")) {
      await answerCallback(cb.id, "Отменено");
      return NextResponse.json({ ok: true });
    }

    await answerCallback(cb.id);
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ ok: true });
  }
}
