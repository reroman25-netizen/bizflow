import { NextRequest, NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import {
  advanceOwnCourierDeliveryStatus,
  ensureCourierBotConfigured,
  sendCourierBotMessage,
} from "@/lib/courierDispatch";

export const dynamic = "force-dynamic";

function getCourierBotToken(): string {
  return (
    process.env.TELEGRAM_COURIER_BOT_TOKEN ||
    process.env.TELEGRAM_NOTIFY_BOT_TOKEN ||
    process.env.TELEGRAM_BOT_TOKEN ||
    ""
  ).trim();
}

function getSiteUrl(): string {
  return (process.env.NEXT_PUBLIC_SITE_URL || "https://tiyin.kz")
    .trim()
    .replace(/\/+$/, "");
}

function normalizeKzPhone(raw: string): string {
  const digits = String(raw || "").replace(/\D/g, "");
  if (digits.length === 11 && digits.startsWith("87")) {
    return "+7" + digits.slice(1);
  }
  if (digits.length === 11 && digits.startsWith("77")) {
    return "+" + digits;
  }
  if (digits.length === 10 && digits.startsWith("7")) {
    return "+7" + digits;
  }
  return String(raw || "").trim();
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

export async function GET() {
  const rawToken = (
    process.env.TELEGRAM_COURIER_BOT_TOKEN ||
    process.env.TELEGRAM_NOTIFY_BOT_TOKEN ||
    process.env.TELEGRAM_BOT_TOKEN ||
    ""
  ).trim();
  const hasDedicatedCourierToken = Boolean(
    (process.env.TELEGRAM_COURIER_BOT_TOKEN || "").trim()
  );
  const siteUrl = (process.env.NEXT_PUBLIC_SITE_URL || "https://tiyin.kz")
    .trim()
    .replace(/\/+$/, "");

  if (!rawToken) {
    return NextResponse.json({
      ok: false,
      error: "TELEGRAM_COURIER_BOT_TOKEN не найден в окружении сервера. Перезапустите контейнер в Coolify после сохранения переменной.",
      hasDedicatedCourierToken,
      siteUrl,
    });
  }

  const webhookUrl = `${siteUrl}/api/telegram/courier-webhook`;

  try {
    const meRes = await fetch(`https://api.telegram.org/bot${rawToken}/getMe`, {
      cache: "no-store",
    });
    const meJson = await meRes.json();

    if (!meJson?.ok) {
      return NextResponse.json({
        ok: false,
        error: "Telegram отклонил токен бота (getMe вернул ok: false). Проверьте значение TELEGRAM_COURIER_BOT_TOKEN.",
        hasDedicatedCourierToken,
        telegramGetMe: meJson,
      });
    }

    const [whRes, menuRes] = await Promise.all([
      fetch(`https://api.telegram.org/bot${rawToken}/setWebhook`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          url: webhookUrl,
          allowed_updates: ["message", "callback_query"],
        }),
      }),
      fetch(`https://api.telegram.org/bot${rawToken}/setChatMenuButton`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          menu_button: {
            type: "web_app",
            text: "🛵 Кабинет курьера",
            web_app: { url: `${siteUrl}/courier` },
          },
        }),
      }),
    ]);

    const whJson = await whRes.json();
    const menuJson = await menuRes.json();

    return NextResponse.json({
      ok: Boolean(whJson?.ok && menuJson?.ok),
      botUsername: meJson?.result?.username || "tiyin_courier_bot",
      hasDedicatedCourierToken,
      webhookUrl,
      setWebhook: whJson,
      setChatMenuButton: menuJson,
    });
  } catch (err) {
    return NextResponse.json({
      ok: false,
      error: err instanceof Error ? err.message : "Ошибка запроса к Telegram API",
    });
  }
}

export async function POST(req: NextRequest) {
  try {
    const update = await req.json();
    const admin = getSupabaseAdmin();
    const siteUrl = getSiteUrl();

    // 1. Обработка текстовых сообщений и /start в @tiyin_courier_bot
    const msg = update?.message;
    const msgChatId = String(msg?.chat?.id || "").trim();
    const msgText = String(msg?.text || "").trim();

    if (msg && msgChatId) {
      // 1a. Курьер отправил свой контакт кнопкой «📱 Поделиться номером телефона»
      if (msg.contact?.phone_number) {
        const normPhone = normalizeKzPhone(String(msg.contact.phone_number));
        const { data: courierByPhone } = await admin
          .from("business_couriers")
          .select("id, name, invite_token, business_id")
          .eq("phone", normPhone)
          .eq("is_active", true)
          .order("created_at", { ascending: false })
          .limit(1)
          .maybeSingle();

        if (!courierByPhone) {
          await sendCourierBotMessage(
            msgChatId,
            `⚠️ Номер <b>${normPhone}</b> пока не найден в списке курьеров.

Попросите владельца или менеджера магазина добавить вас в разделе <b>«TIYIN Доставка → Курьеры»</b> с этим номером телефона.`,
            { remove_keyboard: true }
          );
          return NextResponse.json({ ok: true });
        }

        await admin
          .from("business_couriers")
          .update({ telegram_chat_id: msgChatId })
          .eq("id", courierByPhone.id);

        const { data: biz } = await admin
          .from("businesses")
          .select("name, city")
          .eq("id", courierByPhone.business_id)
          .maybeSingle();

        const cabinetUrl = `${siteUrl}/courier?invite=${encodeURIComponent(
          courierByPhone.invite_token
        )}`;

        await sendCourierBotMessage(
          msgChatId,
          `✅ <b>Добро пожаловать, ${courierByPhone.name}!</b>
Магазин: <b>${
            biz?.name || "TIYIN OS"
          }</b>${biz?.city ? ` (${biz.city})` : ""}

Теперь все заказы на доставку будут приходить сюда. Нажмите кнопку ниже, чтобы открыть карту и выйти на смену:`,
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
            : { remove_keyboard: true }
        );
        return NextResponse.json({ ok: true });
      }

      // 1b. Переход по персональной ссылке-приглашению /start courier_<token>
      if (msgText.startsWith("/start courier_")) {
        const inviteToken = msgText.slice("/start courier_".length).trim();
        if (inviteToken) {
          const { data: courier } = await admin
            .from("business_couriers")
            .select("id, name, invite_token, business_id")
            .eq("invite_token", inviteToken)
            .eq("is_active", true)
            .maybeSingle();

          if (courier) {
            await admin
              .from("business_couriers")
              .update({ telegram_chat_id: msgChatId })
              .eq("id", courier.id);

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

        // Если курьер ещё не привязан — просим отправить номер телефона в 1 нажатие
        await sendCourierBotMessage(
          msgChatId,
          `🛵 <b>TIYIN Курьер</b>

Чтобы войти в свой рабочий кабинет, нажмите кнопку <b>«📱 Поделиться номером телефона»</b> ниже или перейдите по ссылке-приглашению от магазина.`,
          {
            keyboard: [
              [
                {
                  text: "📱 Поделиться номером телефона",
                  request_contact: true,
                },
              ],
            ],
            resize_keyboard: true,
            one_time_keyboard: true,
          }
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
    const cbChatId = String(cb.message?.chat?.id || cb.from?.id || "").trim();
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
        } catch (err) {
          await answerCourierCallback(
            cb.id,
            err instanceof Error ? err.message : "Ошибка обновления статуса",
            true
          );
        }
      }
      return NextResponse.json({ ok: true });
    }

    await answerCourierCallback(cb.id);
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ ok: true });
  }
}
