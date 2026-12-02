import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { sendPushToBusiness } from "@/lib/webPush";
import { awardCashbackForPaidOrder } from "@/lib/cashback";

async function resolveBusinessIdForPush(params: {
  businessId?: string;
  orderId?: string;
  orderCode?: string;
}): Promise<string> {
  if (params.businessId) return params.businessId;
  try {
    const admin = getSupabaseAdmin();
    if (params.orderId) {
      const { data } = await admin
        .from("orders")
        .select("business_id")
        .eq("id", params.orderId)
        .maybeSingle();
      if (data?.business_id) return String(data.business_id);
    }
    if (params.orderCode) {
      const { data } = await admin
        .from("orders")
        .select("business_id")
        .eq("order_code", params.orderCode)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (data?.business_id) return String(data.business_id);
    }
  } catch {
    // ignore
  }
  return "";
}

function escapeHtml(text: string): string {
  return String(text || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

const CHANNEL_LABELS: Record<string, string> = {
  web: "Витрина TIYIN",
  whatsapp: "WhatsApp",
  instagram: "Instagram",
  telegram: "Telegram",
  invoice: "Счёт по ссылке",
};

function getAppBaseUrl(): string {
  const raw = (process.env.NEXT_PUBLIC_SITE_URL || "https://tiyin.kz").trim();
  return raw.replace(/\/+$/, "");
}

function buildWebAppButtonMarkup(text: string, path: string): Record<string, unknown> | undefined {
  const baseUrl = getAppBaseUrl();
  if (!baseUrl.startsWith("https://")) {
    return undefined;
  }
  return {
    inline_keyboard: [
      [
        {
          text,
          web_app: { url: `${baseUrl}${path}` },
        },
      ],
    ],
  };
}

export function resolveOrderRecipientChatIds(
  ownerChatId?: string | null,
  recipients?: unknown
): string[] {
  const result: string[] = [];
  const seen = new Set<string>();

  if (Array.isArray(recipients) && recipients.length > 0) {
    for (const item of recipients) {
      if (item && typeof item === "object" && "chat_id" in item) {
        const cid = String((item as { chat_id?: unknown }).chat_id || "").trim();
        if (cid && !seen.has(cid)) {
          seen.add(cid);
          result.push(cid);
        }
      }
    }
    if (result.length > 0) {
      return result;
    }
  }

  const fallback = String(ownerChatId || "").trim();
  if (fallback) {
    result.push(fallback);
  }
  return result;
}

let webhookSyncPromise: Promise<void> | null = null;
let webhookSyncedForUrl = "";

export async function ensureTelegramWebhookRegistered(
  explicitToken?: string
): Promise<{ ok: boolean; webhookUrl: string; error?: string }> {
  const token = (
    explicitToken ||
    process.env.TELEGRAM_NOTIFY_BOT_TOKEN ||
    process.env.TELEGRAM_BOT_TOKEN ||
    ""
  ).trim();
  const baseUrl = getAppBaseUrl();
  if (!token || !baseUrl.startsWith("https://")) {
    return { ok: false, webhookUrl: "", error: "Missing token or HTTPS site URL" };
  }

  const targetWebhookUrl = `${baseUrl}/api/telegram/webhook`;
  if (webhookSyncedForUrl === targetWebhookUrl) {
    return { ok: true, webhookUrl: targetWebhookUrl };
  }

  if (webhookSyncPromise) {
    await webhookSyncPromise;
    return {
      ok: webhookSyncedForUrl === targetWebhookUrl,
      webhookUrl: targetWebhookUrl,
    };
  }

  webhookSyncPromise = (async () => {
    try {
      const secretToken = (process.env.TELEGRAM_WEBHOOK_SECRET || "").trim();
      const setPayload: Record<string, unknown> = {
        url: targetWebhookUrl,
        allowed_updates: ["message", "callback_query"],
      };
      if (secretToken) {
        setPayload.secret_token = secretToken;
      }

      const res = await fetch(`https://api.telegram.org/bot${token}/setWebhook`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(setPayload),
      });
      if (res.ok) {
        webhookSyncedForUrl = targetWebhookUrl;
      }
    } catch {
      // ignore transient network errors
    } finally {
      webhookSyncPromise = null;
    }
  })();

  await webhookSyncPromise;
  return {
    ok: webhookSyncedForUrl === targetWebhookUrl,
    webhookUrl: targetWebhookUrl,
  };
}

export async function sendTelegramMessage(
  chatId: string,
  htmlText: string,
  replyMarkup?: Record<string, unknown>
): Promise<boolean> {
  const token = (process.env.TELEGRAM_NOTIFY_BOT_TOKEN || process.env.TELEGRAM_BOT_TOKEN || "").trim();
  const cleanChatId = (chatId || "").trim();
  if (!token || !cleanChatId) return false;

  void ensureTelegramWebhookRegistered(token);

  try {
    const payload: Record<string, unknown> = {
      chat_id: cleanChatId,
      text: htmlText,
      parse_mode: "HTML",
      disable_web_page_preview: true,
    };

    if (replyMarkup) {
      payload.reply_markup = replyMarkup;
    }

    const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function sendTelegramMedia(params: {
  chatId: string;
  fileUrl: string;
  isPdf: boolean;
  captionHtml: string;
  replyMarkup?: Record<string, unknown>;
}): Promise<boolean> {
  const token = (process.env.TELEGRAM_NOTIFY_BOT_TOKEN || process.env.TELEGRAM_BOT_TOKEN || "").trim();
  const cleanChatId = (params.chatId || "").trim();
  if (!token || !cleanChatId || !params.fileUrl) return false;

  void ensureTelegramWebhookRegistered(token);

  const method = params.isPdf ? "sendDocument" : "sendPhoto";
  const mediaField = params.isPdf ? "document" : "photo";

  // 1. Сначала пробуем скачать файл чека на сервере и передать бинарно через FormData —
  // так Telegram гарантированно прикрепляет фото/PDF над текстом, даже если URL на self-hosted Supabase
  try {
    const fileRes = await fetch(params.fileUrl, { cache: "no-store" });
    if (fileRes.ok) {
      const arrayBuf = await fileRes.arrayBuffer();
      if (arrayBuf.byteLength > 0 && arrayBuf.byteLength <= 15 * 1024 * 1024) {
        const contentType =
          fileRes.headers.get("content-type") ||
          (params.isPdf ? "application/pdf" : "image/jpeg");
        const ext = params.isPdf
          ? "pdf"
          : contentType.includes("png")
          ? "png"
          : contentType.includes("webp")
          ? "webp"
          : "jpg";

        const fd = new FormData();
        fd.append("chat_id", cleanChatId);
        fd.append(
          mediaField,
          new Blob([arrayBuf], { type: contentType }),
          `receipt.${ext}`
        );
        fd.append("caption", params.captionHtml);
        fd.append("parse_mode", "HTML");
        if (params.replyMarkup) {
          fd.append("reply_markup", JSON.stringify(params.replyMarkup));
        }

        const uploadRes = await fetch(
          `https://api.telegram.org/bot${token}/${method}`,
          {
            method: "POST",
            body: fd,
          }
        );
        if (uploadRes.ok) return true;
      }
    }
  } catch {
    // fallback to URL method below
  }

  // 2. Запасной вариант — передача прямой ссылки в Telegram API
  try {
    const payload: Record<string, unknown> = {
      chat_id: cleanChatId,
      [mediaField]: params.fileUrl,
      caption: params.captionHtml,
      parse_mode: "HTML",
    };

    if (params.replyMarkup) {
      payload.reply_markup = params.replyMarkup;
    }

    const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });

    if (res.ok) return true;

    const fallbackText = `${params.captionHtml}\n\n📎 <a href="${escapeHtml(params.fileUrl)}">Открыть / скачать чек</a>`;
    return sendTelegramMessage(cleanChatId, fallbackText, params.replyMarkup);
  } catch {
    const fallbackText = `${params.captionHtml}\n\n📎 <a href="${escapeHtml(params.fileUrl)}">Открыть / скачать чек</a>`;
    return sendTelegramMessage(cleanChatId, fallbackText, params.replyMarkup);
  }
}

function extractCleanDeliveryAddress(
  rawAddress?: string,
  rawComment?: string,
  orderCode?: string
): { cleanAddress: string; cleanComment: string } {
  let cleanAddress = String(rawAddress || "").trim();
  let cleanComment = String(rawComment || "").trim();

  if (!cleanAddress && cleanComment.toLowerCase().includes("адрес доставки:")) {
    const parts = cleanComment.split("|").map((p) => p.trim());
    const remaining: string[] = [];
    for (const part of parts) {
      if (/^адрес доставки:/i.test(part)) {
        cleanAddress = part.replace(/^адрес доставки:\s*/i, "").trim();
      } else if (part) {
        remaining.push(part);
      }
    }
    cleanComment = remaining.join(" | ");
  }

  if (
    orderCode &&
    (cleanComment === `Счёт ${orderCode}` ||
      cleanComment === `Персональный счёт ${orderCode}`)
  ) {
    cleanComment = "";
  }

  return { cleanAddress, cleanComment };
}

function buildOrderAndReceiptInlineKeyboard(params: {
  orderId?: string;
  orderCode: string;
  source?: string;
  deliveryMethod?: string;
  cleanAddress?: string;
  hasYandexDelivery?: boolean;
  receiptUrl?: string;
  includeConfirmPayment?: boolean;
}): Record<string, unknown> | undefined {
  // Каждая кнопка на всю ширину (1 кнопка в ряд), как в карточке кабинета — текст не обрезается с «...»
  const inlineRows: Record<string, unknown>[][] = [];

  if (params.receiptUrl) {
    inlineRows.push([
      {
        text: "🧾 Посмотреть чек",
        url: params.receiptUrl,
      },
    ]);
  }

  if (params.includeConfirmPayment && params.orderId) {
    inlineRows.push([
      {
        text: "✅ Подтвердить оплату",
        callback_data: `confirm_pay:${params.orderId}`,
      },
    ]);
  }

  // Кнопка вызова курьера Яндекс — для всех заказов с доставкой курьером (2ГИС убран по запросу)
  if (params.deliveryMethod === "Доставка курьером" && params.orderId) {
    inlineRows.push([
      {
        text: "🚕 Вызвать курьера Яндекс",
        callback_data: `deliv_quote:${params.orderId}`,
      },
    ]);
  }

  const baseUrl = getAppBaseUrl();
  if (baseUrl.startsWith("https://")) {
    inlineRows.push([
      {
        text: "📲 Открыть в кабинете",
        web_app: { url: `${baseUrl}/dashboard?tab=orders` },
      },
    ]);
  }

  return inlineRows.length > 0 ? { inline_keyboard: inlineRows } : undefined;
}

export async function notifyOwnerNewOrder(params: {
  chatId?: string;
  chatIds?: string[];
  businessName: string;
  orderId?: string;
  orderCode: string;
  source: string;
  clientName: string;
  clientPhone: string;
  paymentMethod?: string;
  paymentStatusLabel?: string;
  deliveryMethod?: string;
  deliveryFee?: number;
  deliveryAddress?: string;
  hasYandexDelivery?: boolean;
  comment?: string;
  bonusSpent?: number;
  bonusEarned?: number;
  items: { name: string; quantity: number; price: number }[];
  totalPrice: number;
}) {
  const targets =
    params.chatIds && params.chatIds.length > 0
      ? params.chatIds
      : params.chatId
      ? [params.chatId]
      : [];
  if (targets.length === 0) return;

  const fmt = (n: number) => new Intl.NumberFormat("ru-RU").format(Math.round(n));
  const sourceName = CHANNEL_LABELS[params.source] || params.source;
  const { cleanAddress, cleanComment } = extractCleanDeliveryAddress(
    params.deliveryAddress,
    params.comment,
    params.orderCode
  );

  const statusBadge = params.paymentStatusLabel
    ? ` · <i>${escapeHtml(params.paymentStatusLabel)}</i>`
    : "";

  const paymentLineParts: string[] = [];
  if (params.paymentMethod) {
    paymentLineParts.push(`Оплата: ${escapeHtml(params.paymentMethod)}`);
  }
  if (params.deliveryMethod) {
    const feeStr =
      typeof params.deliveryFee === "number" && params.deliveryFee > 0
        ? ` (+${fmt(params.deliveryFee)} ₸)`
        : "";
    paymentLineParts.push(`${escapeHtml(params.deliveryMethod)}${feeStr}`);
  }

  const itemsLines = params.items
    .map((i) => `▫️ ${escapeHtml(i.name)} ×${i.quantity} — ${fmt(i.price * i.quantity)} ₸`)
    .join("\n");

  const text = [
    `<b>${escapeHtml(params.orderCode)}</b> · ${escapeHtml(sourceName)}${statusBadge}`,
    `<b>${escapeHtml(params.businessName)}</b>`,
    ``,
    `<b>${escapeHtml(params.clientName)}</b> • ${escapeHtml(params.clientPhone)}`,
    paymentLineParts.length > 0 ? paymentLineParts.join(" • ") : "",
    cleanAddress ? `📍 <b>Адрес доставки:</b> ${escapeHtml(cleanAddress)}` : "",
    cleanComment ? `💬 Комментарий: ${escapeHtml(cleanComment)}` : "",
    ``,
    itemsLines,
    params.bonusSpent && params.bonusSpent > 0
      ? `🎁 Списано бонусами: <b>−${fmt(params.bonusSpent)} ₸</b>`
      : "",
    ``,
    `💰 <b>Итого: ${fmt(params.totalPrice)} ₸</b>`,
    params.bonusEarned && params.bonusEarned > 0
      ? `✨ После подтверждения оплаты начислится <b>+${fmt(params.bonusEarned)} ₸</b> кэшбэка`
      : "",
  ]
    .filter(Boolean)
    .join("\n");

  const markup = buildOrderAndReceiptInlineKeyboard({
    orderId: params.orderId,
    orderCode: params.orderCode,
    source: params.source,
    deliveryMethod: params.deliveryMethod,
    cleanAddress,
    hasYandexDelivery: params.hasYandexDelivery,
  });

  const pushBizId = await resolveBusinessIdForPush({
    orderId: params.orderId,
    orderCode: params.orderCode,
  });

  await Promise.allSettled([
    ...targets.map((cid) => sendTelegramMessage(cid, text, markup)),
    ...(pushBizId
      ? [
          sendPushToBusiness(pushBizId, {
            title: `${params.source === "invoice" ? "💳 Оплата счёта" : "🛍 Новый заказ"} ${params.orderCode} · ${fmt(params.totalPrice)} ₸`,
            body: `${params.clientName} (${params.clientPhone})${params.paymentStatusLabel ? ` · ${params.paymentStatusLabel}` : ""}`,
            url: "/dashboard?tab=orders",
            tag: `order-${params.orderCode}`,
          }),
        ]
      : []),
  ]);
}

export async function notifyRecipientsKaspiReceipt(params: {
  chatIds: string[];
  businessName: string;
  orderId?: string;
  orderCode: string;
  source?: string;
  clientName: string;
  clientPhone: string;
  deliveryMethod?: string;
  deliveryFee?: number;
  deliveryAddress?: string;
  hasYandexDelivery?: boolean;
  comment?: string;
  bonusSpent?: number;
  bonusEarned?: number;
  items?: { name: string; quantity: number; price: number }[];
  totalPrice: number;
  receiptUrl: string;
  isPdf: boolean;
}) {
  if (!params.chatIds || params.chatIds.length === 0) return;

  const fmt = (n: number) => new Intl.NumberFormat("ru-RU").format(Math.round(n));
  const sourceName = CHANNEL_LABELS[params.source || "web"] || params.source || "Заказ";
  const { cleanAddress, cleanComment } = extractCleanDeliveryAddress(
    params.deliveryAddress,
    params.comment,
    params.orderCode
  );

  const metaParts: string[] = ["Оплата: Kaspi Pay"];
  if (params.deliveryMethod) {
    const feeStr =
      typeof params.deliveryFee === "number" && params.deliveryFee > 0
        ? ` (+${fmt(params.deliveryFee)} ₸)`
        : "";
    metaParts.push(`${escapeHtml(params.deliveryMethod)}${feeStr}`);
  }

  const itemsLines =
    Array.isArray(params.items) && params.items.length > 0
      ? params.items
          .map((i) => `▫️ ${escapeHtml(i.name)} ×${i.quantity} — ${fmt(i.price * i.quantity)} ₸`)
          .join("\n")
      : "";

  const captionHtml = [
    `🧾 <b>${escapeHtml(params.orderCode)}</b> · ${escapeHtml(sourceName)} · <i>Чек на проверке</i>`,
    `<b>${escapeHtml(params.businessName)}</b>`,
    ``,
    `<b>${escapeHtml(params.clientName)}</b> • ${escapeHtml(params.clientPhone)}`,
    metaParts.join(" • "),
    cleanAddress ? `📍 <b>Адрес доставки:</b> ${escapeHtml(cleanAddress)}` : "",
    cleanComment ? `💬 Комментарий: ${escapeHtml(cleanComment)}` : "",
    itemsLines ? `` : "",
    itemsLines,
    params.bonusSpent && params.bonusSpent > 0
      ? `🎁 Списано бонусами: <b>−${fmt(params.bonusSpent)} ₸</b>`
      : "",
    ``,
    `💰 <b>Итого: ${fmt(params.totalPrice)} ₸</b>`,
    params.bonusEarned && params.bonusEarned > 0
      ? `✨ После подтверждения начислится <b>+${fmt(params.bonusEarned)} ₸</b> кэшбэка`
      : "",
  ]
    .filter((line, idx, arr) => !(line === "" && arr[idx - 1] === ""))
    .join("\n");

  const markup = buildOrderAndReceiptInlineKeyboard({
    orderId: params.orderId,
    orderCode: params.orderCode,
    source: params.source,
    deliveryMethod: params.deliveryMethod,
    cleanAddress,
    hasYandexDelivery: params.hasYandexDelivery,
    receiptUrl: params.receiptUrl,
    includeConfirmPayment: true,
  });

  const pushBizId = await resolveBusinessIdForPush({
    orderId: params.orderId,
    orderCode: params.orderCode,
  });

  await Promise.allSettled([
    ...params.chatIds.map((cid) =>
      sendTelegramMedia({
        chatId: cid,
        fileUrl: params.receiptUrl,
        isPdf: params.isPdf,
        captionHtml,
        replyMarkup: markup,
      })
    ),
    ...(pushBizId
      ? [
          sendPushToBusiness(pushBizId, {
            title: `🧾 Чек Kaspi Pay · ${params.orderCode} (${fmt(params.totalPrice)} ₸)`,
            body: `${params.clientName} прикрепил чек. Нажмите, чтобы проверить и подтвердить.`,
            url: "/dashboard?tab=orders",
            tag: `receipt-${params.orderCode}`,
          }),
        ]
      : []),
  ]);
}

export async function handleTelegramConfirmPaymentCallback(params: {
  callbackQueryId: string;
  chatId: string | number;
  messageId: number;
  orderId: string;
  currentCaptionOrText?: string;
  hasMedia?: boolean;
}): Promise<boolean> {
  const token = (
    process.env.TELEGRAM_NOTIFY_BOT_TOKEN ||
    process.env.TELEGRAM_BOT_TOKEN ||
    ""
  ).trim();
  if (!token || !params.orderId) return false;

  const answerCallback = async (text: string, showAlert = false) => {
    await fetch(`https://api.telegram.org/bot${token}/answerCallbackQuery`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        callback_query_id: params.callbackQueryId,
        text,
        show_alert: showAlert,
      }),
    }).catch(() => {});
  };

  try {
    const admin = getSupabaseAdmin();
    const { data: order, error: ordErr } = await admin
      .from("orders")
      .select(
        "id, order_code, business_id, source, payment_status, receipt_url, delivery_method, delivery_address"
      )
      .eq("id", params.orderId)
      .maybeSingle();

    if (ordErr || !order) {
      await answerCallback("Заказ не найден", true);
      return false;
    }

    const nowIso = new Date().toISOString();
    if (order.payment_status !== "paid") {
      // В таблице orders обновляем только существующую колонку payment_status (без paid_at)
      const { error: ordUpdErr } = await admin
        .from("orders")
        .update({ payment_status: "paid" })
        .eq("id", order.id);

      if (ordUpdErr) {
        await answerCallback(
          `Ошибка обновления заказа: ${ordUpdErr.message}`,
          true
        );
        return false;
      }

      // Синхронизируем счёт в business_invoices (по order_id и по коду счёта)
      if (
        order.source === "invoice" ||
        String(order.order_code || "").toUpperCase().startsWith("INV-")
      ) {
        const { error: invErr } = await admin
          .from("business_invoices")
          .update({
            payment_status: "paid",
            paid_at: nowIso,
          })
          .eq("business_id", order.business_id)
          .or(`order_id.eq.${order.id},code.eq.${order.order_code}`);

        if (invErr) {
          await admin
            .from("business_invoices")
            .update({ payment_status: "paid" })
            .eq("business_id", order.business_id)
            .eq("code", order.order_code);
        }
      }
    }

    const cbRes = await awardCashbackForPaidOrder(order.id);
    const totalBonusGranted = cbRes.awarded + cbRes.welcomeAwarded;
    await answerCallback(
      totalBonusGranted > 0
        ? `✅ Оплата подтверждена! Клиенту начислено +${totalBonusGranted} ₸ кэшбэка`
        : "✅ Оплата подтверждена!"
    );

    const updatedMarkup = buildOrderAndReceiptInlineKeyboard({
      orderId: order.id,
      orderCode: order.order_code,
      source: order.source,
      deliveryMethod: order.delivery_method,
      cleanAddress: order.delivery_address,
      hasYandexDelivery: true,
      receiptUrl: order.receipt_url || undefined,
      includeConfirmPayment: false,
    });

    let edited = false;
    if (params.currentCaptionOrText && params.messageId) {
      const nextCaption = params.currentCaptionOrText
        .replace(/Чек на проверке/gi, "✅ Оплата подтверждена")
        .replace(/ожидает чек/gi, "✅ Оплата подтверждена");

      const editEndpoint = params.hasMedia
        ? "editMessageCaption"
        : "editMessageText";
      const bodyPayload: Record<string, unknown> = {
        chat_id: params.chatId,
        message_id: params.messageId,
        parse_mode: "HTML",
        reply_markup: updatedMarkup,
      };
      if (params.hasMedia) {
        bodyPayload.caption = nextCaption;
      } else {
        bodyPayload.text = nextCaption;
      }

      const editRes = await fetch(
        `https://api.telegram.org/bot${token}/${editEndpoint}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(bodyPayload),
        }
      ).catch(() => null);

      edited = Boolean(editRes && editRes.ok);
    }

    if (!edited && updatedMarkup && params.messageId) {
      await fetch(
        `https://api.telegram.org/bot${token}/editMessageReplyMarkup`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            chat_id: params.chatId,
            message_id: params.messageId,
            reply_markup: updatedMarkup,
          }),
        }
      ).catch(() => {});
    }

    return true;
  } catch {
    await answerCallback("Ошибка при подтверждении оплаты", true);
    return false;
  }
}

export async function notifyOwnerHandoff(params: {
  chatId: string;
  businessName: string;
  channel: string;
  clientName: string;
  clientPhone?: string;
  reason: string;
  lastMessage: string;
}) {
  if (!params.chatId) return;

  const channelName = CHANNEL_LABELS[params.channel] || params.channel;
  const text = [
    `🔔 <b>TIYIN AI зовет менеджера</b> (${escapeHtml(channelName)})`,
    `Компания: <b>${escapeHtml(params.businessName)}</b>`,
    ``,
    `👤 Клиент: ${escapeHtml(params.clientName)}${params.clientPhone ? ` (${escapeHtml(params.clientPhone)})` : ""}`,
    `⚠️ Причина: ${escapeHtml(params.reason)}`,
    `💬 Последнее сообщение: «${escapeHtml(params.lastMessage)}»`,
    ``,
    `<i>ИИ-агент поставил этот чат на паузу. Откройте раздел TIYIN AI в кабинете.</i>`,
  ].join("\n");

  const markup = buildWebAppButtonMarkup(
    "Открыть диалог в кабинете",
    "/dashboard?tab=ai"
  );

  await sendTelegramMessage(params.chatId, text, markup);
}

export async function notifySuperAdminSubscription(params: {
  businessName: string;
  businessSlug: string;
  channels: string[];
  monthlyPrice: number;
  estimatedDays: number;
  contactPhone: string;
  comment?: string;
}) {
  const adminChatId = process.env.ADMIN_TELEGRAM_CHAT_ID || "";
  if (!adminChatId) return;

  const text = [
    `🚀 <b>Новая заявка на подписку TIYIN AI!</b>`,
    `Бизнес: <b>${escapeHtml(params.businessName)}</b> (/${escapeHtml(params.businessSlug)})`,
    `Каналы: ${escapeHtml(params.channels.join(", "))}`,
    `Тариф: <b>${new Intl.NumberFormat("ru-RU").format(params.monthlyPrice)} ₸/мес</b> (срок запуска: ${params.estimatedDays} дн.)`,
    `Контакт: ${escapeHtml(params.contactPhone || "не указан")}`,
    params.comment ? `Комментарий: ${escapeHtml(params.comment)}` : "",
  ]
    .filter(Boolean)
    .join("\n");

  const markup = buildWebAppButtonMarkup("Открыть админку", "/admin");

  await sendTelegramMessage(adminChatId, text, markup);
}

export async function notifyOwnerBillingReminder(params: {
  chatId: string;
  businessName: string;
  daysLeft: number;
  activeUntilFormatted: string;
  monthlyPrice: number;
  yearlyPrice: number;
}) {
  if (!params.chatId) return false;

  const fmt = (n: number) => new Intl.NumberFormat("ru-RU").format(n);
  let headline = "";
  if (params.daysLeft > 1) {
    headline = `⏳ <b>Через ${params.daysLeft} дн. заканчивается бесплатный период</b>`;
  } else if (params.daysLeft === 1) {
    headline = `⏳ <b>Завтра заканчивается срок действия тарифа</b>`;
  } else if (params.daysLeft === 0) {
    headline = `🔔 <b>Сегодня заканчивается срок действия тарифа</b>`;
  } else {
    headline = `⚠️ <b>Срок действия тарифа истек (${Math.abs(params.daysLeft)} дн. назад)</b>`;
  }

  const text = [
    headline,
    `Компания: <b>${escapeHtml(params.businessName)}</b>`,
    `Дата окончания: <b>${escapeHtml(params.activeUntilFormatted)}</b>`,
    ``,
    `Мы по-прежнему берем <b>0% комиссии с ваших продаж</b>.`,
    `Выберите удобный вариант продления:`,
    `• Помесячно: <b>${fmt(params.monthlyPrice)} ₸ / мес</b>`,
    `• Выгодно на год (2 мес. в подарок): <b>${fmt(params.yearlyPrice)} ₸ / год</b>`,
    ``,
    `Для продления напишите нам в Telegram: @tiyinkz`,
  ].join("\n");

  const markup = buildWebAppButtonMarkup("Открыть кабинет", "/dashboard?tab=settings");
  return sendTelegramMessage(params.chatId, text, markup);
}

export async function notifySuperAdminBillingDigest(params: {
  items: {
    name: string;
    slug: string;
    phone: string;
    daysUsed: number;
    daysLeft: number;
    activeUntilFormatted: string;
    planTier: string;
  }[];
}) {
  const adminChatId = process.env.ADMIN_TELEGRAM_CHAT_ID || "";
  if (!adminChatId || params.items.length === 0) return false;

  const lines = params.items.map((item, idx) => {
    const statusText =
      item.daysLeft < 0
        ? `просрочено ${Math.abs(item.daysLeft)} дн.`
        : item.daysLeft === 0
        ? `истекает СЕГОДНЯ`
        : `осталось ${item.daysLeft} дн.`;
    const planLabel = item.planTier === "ai_autopilot" ? "TIYIN AI" : "База";
    return `${idx + 1}. <b>${escapeHtml(item.name)}</b> (/${escapeHtml(item.slug)}) — ${planLabel}, ${statusText} (до ${escapeHtml(item.activeUntilFormatted)}), в системе ${item.daysUsed} дн.${item.phone ? ` • ${escapeHtml(item.phone)}` : ""}`;
  });

  const text = [
    `💳 <b>Сводка по срокам и оплатам TIYIN Space (${params.items.length})</b>`,
    ``,
    ...lines,
    ``,
    `<i>Откройте вкладку «Биллинг» в админке, чтобы отметить оплату в 1 клик.</i>`,
  ].join("\n");

  const markup = buildWebAppButtonMarkup("Открыть админку", "/admin");
  return sendTelegramMessage(adminChatId, text, markup);
}

export async function notifySuperAdminDeliveryTopup(params: {
  businessName: string;
  businessSlug: string;
  amount: number;
  contactPhone?: string;
  comment?: string;
}) {
  const adminChatId = process.env.ADMIN_TELEGRAM_CHAT_ID || "";
  if (!adminChatId) return false;

  const text = [
    `💳 <b>Заявка на пополнение «TIYIN Доставка»</b>`,
    `Компания: <b>${escapeHtml(params.businessName)}</b> (/${escapeHtml(params.businessSlug)})`,
    `Сумма: <b>${new Intl.NumberFormat("ru-RU").format(params.amount)} ₸</b>`,
    params.contactPhone ? `📞 Контакт: ${escapeHtml(params.contactPhone)}` : "",
    params.comment ? `💬 Комментарий: ${escapeHtml(params.comment)}` : "",
  ]
    .filter(Boolean)
    .join("\n");

  return sendTelegramMessage(adminChatId, text);
}

export async function notifyDeliveryStatusUpdate(params: {
  chatIds: string[];
  businessName: string;
  orderCode: string;
  status: string;
  courierName?: string;
  trackingUrl?: string;
  finalPrice?: number;
  error?: string;
}) {
  if (!params.chatIds || params.chatIds.length === 0) return;

  const labels: Record<string, string> = {
    courier_found: "🚕 Курьер назначен и едет к вам",
    picked_up: "📦 Курьер забрал заказ и едет к клиенту",
    delivered: "✅ Заказ успешно доставлен клиенту",
    cancelled: "⚠️ Доставка отменена",
    failed: "❌ Ошибка вызова курьера",
  };

  const lines = [
    `<b>${labels[params.status] || escapeHtml(params.status)}</b>`,
    `Заказ: <b>${escapeHtml(params.orderCode)}</b> (${escapeHtml(params.businessName)})`,
    params.courierName ? `👤 Курьер: ${escapeHtml(params.courierName)}` : "",
    params.finalPrice && params.status === "delivered"
      ? `🚕 Тариф Яндекс Доставки: <b>${new Intl.NumberFormat("ru-RU").format(
          params.finalPrice
        )} ₸</b>`
      : "",
    params.error ? `Причина: ${escapeHtml(params.error)}` : "",
    params.trackingUrl
      ? `📍 <a href="${escapeHtml(params.trackingUrl)}">Отследить курьера на карте</a>`
      : "",
  ].filter(Boolean);

  const pushBizId = await resolveBusinessIdForPush({
    orderCode: params.orderCode,
  });

  await Promise.allSettled([
    ...params.chatIds.map((cid) => sendTelegramMessage(cid, lines.join("\n"))),
    ...(pushBizId
      ? [
          sendPushToBusiness(pushBizId, {
            title: `${labels[params.status] || "Обновление доставки"} · ${params.orderCode}`,
            body: params.courierName
              ? `Курьер: ${params.courierName}`
              : params.businessName,
            url: "/dashboard?tab=orders",
            tag: `delivery-${params.orderCode}`,
          }),
        ]
      : []),
  ]);
}

export async function notifyAdminDeliveryAlert(htmlText: string) {
  const adminChatId = (process.env.ADMIN_TELEGRAM_CHAT_ID || "").trim();
  if (!adminChatId) return;
  await sendTelegramMessage(adminChatId, htmlText);
}

export async function notifyAdminShopReport(params: {
  businessName: string;
  businessSlug: string;
  reason: string;
  details: string;
  orderCode?: string;
  reporterContact?: string;
}) {
  const adminChatId = (process.env.ADMIN_TELEGRAM_CHAT_ID || "").trim();
  if (!adminChatId) return false;

  const text = [
    `🚨 <b>Жалоба на витрину (ст. 33-1 ЗРК)</b>`,
    `Магазин: <b>${escapeHtml(params.businessName)}</b> (/${escapeHtml(params.businessSlug)})`,
    `Причина: <b>${escapeHtml(params.reason)}</b>`,
    params.orderCode ? `Заказ: ${escapeHtml(params.orderCode)}` : "",
    params.details ? `Описание: ${escapeHtml(params.details)}` : "",
    params.reporterContact ? `Контакт заявителя: ${escapeHtml(params.reporterContact)}` : "",
  ]
    .filter(Boolean)
    .join("\n");

  return sendTelegramMessage(adminChatId, text);
}
