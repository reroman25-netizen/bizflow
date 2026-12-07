import { assignOwnCourierToOrder } from "./courierDispatch";
import { courierCabinetUrl, getCourierBotToken } from "./courierTelegramAuth";
import { getSupabaseAdmin } from "./supabaseAdmin";
import { renderOwnerNewOrder, resolveOrderRecipientChatIds } from "./telegramNotify";
import { sendPushToBusiness } from "./webPush";

type Job = {
  id: string;
  claim_token: string;
  business_id: string;
  order_id: string;
  kind: "business_telegram" | "assign_courier" | "courier_telegram";
  operation_key: string;
  target: string | null;
};

type Outcome = "ok" | "retry" | "reject" | "uncertain";
type Message = { token: string; recipient: string; text: string; markup?: Record<string, unknown> };
type Admin = ReturnType<typeof getSupabaseAdmin>;

export async function sendOutboxTelegram(message: Message): Promise<{ outcome: Outcome; delay?: number }> {
  try {
    const response = await fetch(`https://api.telegram.org/bot${message.token}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      redirect: "error",
      signal: AbortSignal.timeout(10000),
      body: JSON.stringify({
        chat_id: message.recipient, text: message.text, parse_mode: "HTML",
        disable_web_page_preview: true, reply_markup: message.markup,
      }),
    });
    const result = await response.json().catch(() => null);
    if (response.ok && result?.ok === true && Number.isInteger(result?.result?.message_id)) return { outcome: "ok" };
    if (response.status === 429 && result?.ok === false && result.error_code === 429) {
      const delay = Number(result.parameters?.retry_after);
      return { outcome: "retry", delay: Number.isFinite(delay) ? Math.min(86400, Math.max(0, Math.ceil(delay))) : undefined };
    }
    if ([400, 401, 403, 404].includes(response.status) && result?.ok === false &&
        result.error_code === response.status) return { outcome: "reject" };
    return { outcome: "uncertain" };
  } catch {
    // Neither a timeout nor a closed socket proves Telegram did not accept the message.
    return { outcome: "uncertain" };
  }
}

async function advance(admin: Admin, job: Job, result: Outcome | "send", delay = 0) {
  const { data, error } = await admin.rpc("advance_tiyin_outbox", {
    p_business: job.business_id, p_id: job.id, p_token: job.claim_token, p_result: result, p_delay: delay,
  });
  if (error) throw error;
  return data === true;
}

function html(value: unknown) {
  return String(value ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

async function prepareMessage(admin: Admin, job: Job) {
  const orders = await admin.from("orders")
    .select("id,order_code,source,client_name,client_phone,payment_method,payment_status,delivery_method,delivery_fee,delivery_address,comment,bonus_spent,bonus_earned,items,total_price,status")
    .eq("business_id", job.business_id).eq("id", job.order_id).maybeSingle();
  const business = await admin.from("businesses").select("name,delivery_api_enabled")
    .eq("id", job.business_id).maybeSingle();
  if (orders.error || business.error) throw Error("Order notification lookup failed");
  const order = orders.data;
  const shop = business.data;
  if (!order || !shop || order.status === "cancelled" || !job.target) return null;

  if (job.kind === "business_telegram") {
    const { data, error } = await admin.from("business_channels")
      .select("owner_telegram_chat_id,telegram_order_recipients").eq("business_id", job.business_id).maybeSingle();
    if (error) throw error;
    const recipients = resolveOrderRecipientChatIds(data?.owner_telegram_chat_id, data?.telegram_order_recipients);
    if (!recipients.includes(job.target) && String(data?.owner_telegram_chat_id ?? "") !== job.target) return null;
    const token = (process.env.TELEGRAM_NOTIFY_BOT_TOKEN || process.env.TELEGRAM_BOT_TOKEN || "").trim();
    if (!token) throw Error("Telegram unavailable");
    return {
      message: {
        token, recipient: job.target,
        ...renderOwnerNewOrder({
          orderId: order.id, orderCode: order.order_code, source: order.source, businessName: shop.name,
          clientName: order.client_name, clientPhone: order.client_phone, comment: order.comment,
          paymentMethod: order.payment_method, deliveryMethod: order.delivery_method, deliveryFee: order.delivery_fee,
          deliveryAddress: order.delivery_address, bonusSpent: order.bonus_spent, bonusEarned: order.bonus_earned,
          items: Array.isArray(order.items) ? order.items : [], totalPrice: order.total_price,
          hasYandexDelivery: shop.delivery_api_enabled,
        }),
      },
      order,
    };
  }

  const [delivery, courier] = await Promise.all([
    admin.from("deliveries").select("id,pickup_address,dropoff_address,distance_km,eta_minutes,courier_payout")
      .eq("business_id", job.business_id).eq("order_id", job.order_id)
      .eq("id", job.operation_key).eq("courier_id", job.target).eq("provider", "own_courier")
      .eq("status", "request_sent").maybeSingle(),
    admin.from("business_couriers").select("telegram_chat_id")
      .eq("business_id", job.business_id).eq("id", job.target).eq("is_active", true)
      .not("courier_verified_at", "is", null).maybeSingle(),
  ]);
  if (delivery.error || courier.error) throw Error("Courier notification lookup failed");
  if (!delivery.data || !courier.data?.telegram_chat_id) return null;
  const token = getCourierBotToken();
  if (!token) throw Error("Courier Telegram unavailable");
  const d = delivery.data;
  const cabinet = courierCabinetUrl(job.target);
  const buttons: Record<string, unknown>[][] = [[{ text: "✅ Принять заказ", callback_data: `courier_act:accept:${d.id}` }]];
  if (cabinet.startsWith("https://")) buttons.push([{ text: "🗺 Открыть карту и навигатор", web_app: { url: cabinet } }]);
  return {
    message: {
      token, recipient: courier.data.telegram_chat_id,
      text: [
        `🛵 <b>Новый заказ на доставку · ${html(order.order_code)}</b>`,
        `Компания: <b>${html(shop.name)}</b>`,
        `🏪 Забрать: ${html(d.pickup_address)}`,
        `📍 Отвезти: ${html(d.dropoff_address)}`,
        `👤 Клиент: ${html(order.client_name)} • ${html(order.client_phone)}`,
        order.payment_status === "paid" ? "✅ Оплачено онлайн" : `💵 К оплате: ${html(order.total_price)} ₸ (${html(order.payment_method)})`,
        `📏 ~${html(d.distance_km)} км · ${html(d.eta_minutes)} мин · Выплата: ${html(d.courier_payout)} ₸`,
      ].join("\n"),
      markup: { inline_keyboard: buttons },
    },
    order,
  };
}

async function processJob(admin: Admin, job: Job) {
  if (job.kind === "assign_courier") {
    try {
      const result = await assignOwnCourierToOrder({
        businessId: job.business_id, orderId: job.order_id, autoPick: true,
        outbox: { id: job.id, claimToken: job.claim_token },
      });
      // A concurrently assigned delivery already has its own notification path.
      if (result.alreadyExisted) await advance(admin, job, "ok");
    } catch {
      await advance(admin, job, "retry");
    }
    return;
  }

  let prepared;
  try {
    prepared = await prepareMessage(admin, job);
  } catch {
    await advance(admin, job, "retry");
    return;
  }
  if (!prepared) {
    await advance(admin, job, "reject");
    return;
  }
  if (!(await advance(admin, job, "send"))) return;
  const result = await sendOutboxTelegram(prepared.message);
  if (!(await advance(admin, job, result.outcome, result.delay))) return;
  if (job.kind !== "business_telegram" || result.outcome !== "ok") return;

  // Preserve the existing best-effort web push, once for the first confirmed business notification.
  const { data, error } = await admin.from("orders").update({ notified_at: new Date().toISOString() })
    .eq("business_id", job.business_id).eq("id", job.order_id).is("notified_at", null).select("id").maybeSingle();
  if (error || !data) return;
  const order = prepared.order;
  await sendPushToBusiness(job.business_id, {
    title: `🛍 Новый заказ ${order.order_code} · ${order.total_price} ₸`,
    body: `${order.client_name} (${order.client_phone})`,
    url: "/dashboard?tab=orders", tag: `order-${order.order_code}`,
  }, AbortSignal.timeout(5000)).catch(() => {});
}

export async function runOrderOutboxTick() {
  const admin = getSupabaseAdmin();
  const deadline = Date.now() + 25000;
  let processed = 0;
  let failed = 0;
  while (processed < 4 && Date.now() < deadline) {
    const { data, error } = await admin.rpc("claim_tiyin_outbox", {
      p_kinds: ["business_telegram", "assign_courier", "courier_telegram"],
    }).maybeSingle<Job>();
    if (error) throw error;
    if (!data) break;
    processed++;
    try {
      await processJob(admin, data);
    } catch {
      // Preserve the persisted stage. A lease expiring in sending is quarantined.
      failed++;
    }
  }
  return { processed, failed };
}
