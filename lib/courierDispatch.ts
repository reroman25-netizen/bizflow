import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import {
  estimateTripMinutes,
  geocodeAddressInCity,
  getCityGeoPreset,
  haversineDistanceKm,
} from "@/lib/kzGeo";
import {
  notifyDeliveryStatusUpdate,
  resolveOrderRecipientChatIds,
} from "@/lib/telegramNotify";

export interface BusinessCourierRow {
  id: string;
  business_id: string;
  name: string;
  phone: string;
  transport_type: "car" | "moto" | "bicycle" | "foot";
  work_zone: string;
  work_schedule: string;
  payout_per_delivery: number;
  max_concurrent_orders: number;
  invite_token: string;
  telegram_chat_id: string;
  is_active: boolean;
  is_online: boolean;
  last_lat: number | null;
  last_lng: number | null;
  last_location_at: string | null;
  completed_count: number;
  total_earned: number;
  created_at: string;
}

export interface RankedCourierCandidate {
  courier: BusinessCourierRow;
  score: number;
  isOnline: boolean;
  activeOrdersCount: number;
  canAcceptMore: boolean;
  distanceToStoreKm: number | null;
  zoneMatched: boolean;
  transportMatched: boolean;
  reasons: string[];
}

export const TRANSPORT_LABELS: Record<string, string> = {
  car: "🚗 Авто",
  moto: "🏍 Мото",
  bicycle: "🚲 Вело",
  foot: "🚶 Пеший",
};

export const COURIER_BOT_USERNAME = "tiyin_courier_bot";

function getSiteUrl(): string {
  return (process.env.NEXT_PUBLIC_SITE_URL || "https://tiyin.kz")
    .trim()
    .replace(/\/+$/, "");
}

function getCourierBotToken(): string {
  return (
    process.env.TELEGRAM_COURIER_BOT_TOKEN ||
    process.env.TELEGRAM_NOTIFY_BOT_TOKEN ||
    process.env.TELEGRAM_BOT_TOKEN ||
    ""
  ).trim();
}

let courierBotConfiguredFor = "";
let courierBotConfigPromise: Promise<void> | null = null;

export async function ensureCourierBotConfigured(): Promise<{
  ok: boolean;
  webhookUrl: string;
  botUsername: string;
  error?: string;
}> {
  const token = getCourierBotToken();
  const siteUrl = getSiteUrl();
  if (!token || !siteUrl.startsWith("https://")) {
    return {
      ok: false,
      webhookUrl: "",
      botUsername: COURIER_BOT_USERNAME,
      error: "Missing TELEGRAM_COURIER_BOT_TOKEN or HTTPS site URL",
    };
  }

  const webhookUrl = `${siteUrl}/api/telegram/courier-webhook`;
  if (courierBotConfiguredFor === webhookUrl) {
    return { ok: true, webhookUrl, botUsername: COURIER_BOT_USERNAME };
  }

  if (courierBotConfigPromise) {
    await courierBotConfigPromise;
    return {
      ok: courierBotConfiguredFor === webhookUrl,
      webhookUrl,
      botUsername: COURIER_BOT_USERNAME,
    };
  }

  courierBotConfigPromise = (async () => {
    try {
      const [whRes] = await Promise.all([
        fetch(`https://api.telegram.org/bot${token}/setWebhook`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            url: webhookUrl,
            allowed_updates: ["message", "callback_query"],
          }),
        }),
        fetch(`https://api.telegram.org/bot${token}/setChatMenuButton`, {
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
      if (whRes.ok) {
        courierBotConfiguredFor = webhookUrl;
      }
    } catch {
      // ignore transient network errors
    } finally {
      courierBotConfigPromise = null;
    }
  })();

  await courierBotConfigPromise;
  return {
    ok: courierBotConfiguredFor === webhookUrl,
    webhookUrl,
    botUsername: COURIER_BOT_USERNAME,
  };
}

export async function sendCourierBotMessage(
  chatId: string,
  htmlText: string,
  replyMarkup?: Record<string, unknown>
): Promise<boolean> {
  const token = getCourierBotToken();
  const cleanChatId = String(chatId || "").trim();
  if (!token || !cleanChatId) return false;

  void ensureCourierBotConfigured();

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

export async function resolveOrderAndStoreGeo(params: {
  businessId: string;
  orderId: string;
}) {
  const admin = getSupabaseAdmin();
  const [bizRes, ordRes] = await Promise.all([
    admin
      .from("businesses")
      .select(
        "id, name, city, address, phone, delivery_pickup_address, delivery_pickup_lat, delivery_pickup_lng, delivery_pickup_entrance, delivery_pickup_phone, delivery_pickup_comment, courier_dispatch_mode, courier_default_payout"
      )
      .eq("id", params.businessId)
      .maybeSingle(),
    admin
      .from("orders")
      .select("*")
      .eq("id", params.orderId)
      .eq("business_id", params.businessId)
      .maybeSingle(),
  ]);

  const business = bizRes.data;
  const order = ordRes.data;
  if (!business) throw new Error("Компания не найдена.");
  if (!order) throw new Error("Заказ не найден.");

  const cityName = String(business.city || "Алматы").trim();
  const cityPreset = getCityGeoPreset(cityName);

  const rawPickup = (
    business.delivery_pickup_address ||
    [cityName, business.address].filter(Boolean).join(", ") ||
    cityName
  ).trim();

  let pickupLat =
    business.delivery_pickup_lat != null ? Number(business.delivery_pickup_lat) : null;
  let pickupLng =
    business.delivery_pickup_lng != null ? Number(business.delivery_pickup_lng) : null;

  if (pickupLat == null || pickupLng == null) {
    const geoA = await geocodeAddressInCity(rawPickup, cityName);
    pickupLat = geoA ? geoA.lat : cityPreset.lat;
    pickupLng = geoA ? geoA.lng : cityPreset.lng;
    await admin
      .from("businesses")
      .update({
        delivery_pickup_address: rawPickup,
        delivery_pickup_lat: pickupLat,
        delivery_pickup_lng: pickupLng,
      })
      .eq("id", business.id);
  }

  let rawDropoff = String(order.delivery_address || "").trim();
  if (!rawDropoff && order.comment) {
    const m = String(order.comment).match(/Адрес доставки:\s*([^|]+)/i);
    if (m) rawDropoff = m[1].trim();
  }
  if (!rawDropoff) {
    rawDropoff = `${cityName}, адрес уточнить по телефону`;
  }

  const geoB = await geocodeAddressInCity(rawDropoff, cityName);
  const dropoffLat = geoB ? geoB.lat : pickupLat;
  const dropoffLng = geoB ? geoB.lng : pickupLng;
  const dropoffAddress = geoB?.fullname || `${cityName}, ${rawDropoff}`;

  const tripDistanceKm = haversineDistanceKm(
    pickupLat,
    pickupLng,
    dropoffLat,
    dropoffLng
  );

  return {
    business,
    order,
    cityName,
    pickup: {
      address: rawPickup.toLowerCase().includes(cityName.toLowerCase())
        ? rawPickup
        : `${cityName}, ${rawPickup}`,
      lat: pickupLat,
      lng: pickupLng,
      entrance: business.delivery_pickup_entrance || "",
      phone: business.delivery_pickup_phone || business.phone || "",
      comment: business.delivery_pickup_comment || "",
    },
    dropoff: {
      address: dropoffAddress,
      lat: dropoffLat,
      lng: dropoffLng,
    },
    tripDistanceKm,
  };
}

export async function rankCouriersForOrder(params: {
  businessId: string;
  orderId: string;
}) {
  const admin = getSupabaseAdmin();
  const geoCtx = await resolveOrderAndStoreGeo(params);

  const [couriersRes, activeDelivRes] = await Promise.all([
    admin
      .from("business_couriers")
      .select("*")
      .eq("business_id", params.businessId)
      .eq("is_active", true)
      .order("created_at", { ascending: true }),
    admin
      .from("deliveries")
      .select("id, courier_id, status, dropoff_lat, dropoff_lng")
      .eq("business_id", params.businessId)
      .not("courier_id", "is", null)
      .in("status", ["queued", "request_sent", "courier_found", "picked_up"]),
  ]);

  const couriers = (couriersRes.data as BusinessCourierRow[]) || [];
  const activeDelivs = activeDelivRes.data || [];

  const activeByCourier = new Map<
    string,
    { count: number; lastDropLat: number | null; lastDropLng: number | null }
  >();
  for (const d of activeDelivs) {
    const cid = String(d.courier_id || "");
    if (!cid) continue;
    const prev = activeByCourier.get(cid) || {
      count: 0,
      lastDropLat: null,
      lastDropLng: null,
    };
    prev.count += 1;
    if (d.dropoff_lat != null && d.dropoff_lng != null) {
      prev.lastDropLat = Number(d.dropoff_lat);
      prev.lastDropLng = Number(d.dropoff_lng);
    }
    activeByCourier.set(cid, prev);
  }

  const dropoffLower = `${geoCtx.dropoff.address} ${geoCtx.order.comment || ""}`.toLowerCase();

  const candidates: RankedCourierCandidate[] = couriers.map((c) => {
    const activeInfo = activeByCourier.get(c.id) || {
      count: 0,
      lastDropLat: null,
      lastDropLng: null,
    };
    const maxCap = Math.max(1, Number(c.max_concurrent_orders || 3));
    const canAcceptMore = c.is_online && activeInfo.count < maxCap;

    let score = 0;
    const reasons: string[] = [];

    if (c.is_online) {
      score += 100;
      reasons.push("На смене");
    } else {
      reasons.push("Не на смене");
    }

    if (activeInfo.count === 0) {
      score += 40;
      reasons.push("Свободен");
    } else if (activeInfo.count < maxCap) {
      score += Math.max(5, 30 - activeInfo.count * 12);
      reasons.push(`В работе: ${activeInfo.count}/${maxCap}`);
    } else {
      score -= 80;
      reasons.push(`Занят (${activeInfo.count}/${maxCap})`);
    }

    const refLat =
      activeInfo.lastDropLat != null
        ? activeInfo.lastDropLat
        : c.last_lat != null
        ? Number(c.last_lat)
        : null;
    const refLng =
      activeInfo.lastDropLng != null
        ? activeInfo.lastDropLng
        : c.last_lng != null
        ? Number(c.last_lng)
        : null;

    let distanceToStoreKm: number | null = null;
    if (refLat != null && refLng != null) {
      distanceToStoreKm = haversineDistanceKm(
        refLat,
        refLng,
        geoCtx.pickup.lat,
        geoCtx.pickup.lng
      );
      if (distanceToStoreKm <= 1.5) {
        score += 35;
      } else if (distanceToStoreKm <= 3.5) {
        score += 25;
      } else if (distanceToStoreKm <= 7) {
        score += 15;
      } else {
        score += 5;
      }
      reasons.push(`${distanceToStoreKm} км от точки`);
    }

    const zoneClean = String(c.work_zone || "Весь город").trim();
    const isAllCity =
      !zoneClean ||
      zoneClean.toLowerCase() === "весь город" ||
      zoneClean.toLowerCase() === "все районы";
    const zoneTokens = zoneClean
      .toLowerCase()
      .split(/[,;/]+/)
      .map((t) => t.trim())
      .filter((t) => t.length >= 3);
    const zoneMatched =
      isAllCity || zoneTokens.some((tok) => dropoffLower.includes(tok));

    if (zoneMatched) {
      score += 20;
      if (!isAllCity) reasons.push(`Зона: ${zoneClean}`);
    } else {
      score -= 15;
    }

    const dist = geoCtx.tripDistanceKm;
    const tType = c.transport_type || "car";
    const transportMatched =
      tType === "car" ||
      (tType === "moto" && dist <= 10) ||
      (tType === "bicycle" && dist <= 4.5) ||
      (tType === "foot" && dist <= 2.2);

    if (transportMatched) {
      score += 15;
    } else {
      score -= 10;
    }
    reasons.push(TRANSPORT_LABELS[tType] || "🚗 Авто");

    return {
      courier: c,
      score,
      isOnline: Boolean(c.is_online),
      activeOrdersCount: activeInfo.count,
      canAcceptMore,
      distanceToStoreKm,
      zoneMatched,
      transportMatched,
      reasons,
    };
  });

  candidates.sort((a, b) => b.score - a.score);

  return {
    ...geoCtx,
    etaMinutes: estimateTripMinutes(geoCtx.tripDistanceKm, "car"),
    candidates,
  };
}

export async function assignOwnCourierToOrder(params: {
  businessId: string;
  orderId: string;
  courierId?: string;
  autoPick?: boolean;
}) {
  const admin = getSupabaseAdmin();

  const { data: existingActive } = await admin
    .from("deliveries")
    .select("*")
    .eq("order_id", params.orderId)
    .not("status", "in", "(cancelled,failed)")
    .maybeSingle();

  if (existingActive) {
    return { delivery: existingActive, alreadyExisted: true };
  }

  const ranked = await rankCouriersForOrder({
    businessId: params.businessId,
    orderId: params.orderId,
  });

  let selectedCandidate: RankedCourierCandidate | undefined;
  if (params.courierId) {
    selectedCandidate = ranked.candidates.find(
      (c) => c.courier.id === params.courierId
    );
  }
  if (!selectedCandidate && params.autoPick) {
    selectedCandidate =
      ranked.candidates.find((c) => c.canAcceptMore) ||
      ranked.candidates.find((c) => c.isOnline) ||
      ranked.candidates[0];
  }

  if (!selectedCandidate) {
    throw new Error(
      "Нет доступных курьеров. Добавьте курьера в «Настройки → Доставка → Мои курьеры»."
    );
  }

  const courier = selectedCandidate.courier;
  const payout = Math.max(
    0,
    Math.round(
      Number(
        courier.payout_per_delivery ??
          ranked.business.courier_default_payout ??
          800
      )
    )
  );
  const eta = estimateTripMinutes(
    ranked.tripDistanceKm,
    courier.transport_type || "car"
  );
  const nowIso = new Date().toISOString();

  const { data: created, error: insErr } = await admin
    .from("deliveries")
    .insert({
      order_id: ranked.order.id,
      business_id: ranked.business.id,
      provider: "own_courier",
      status: "request_sent",
      provider_price: 0,
      courier_id: courier.id,
      courier_name: courier.name,
      courier_phone: courier.phone,
      courier_payout: payout,
      pickup_address: ranked.pickup.address,
      pickup_lat: ranked.pickup.lat,
      pickup_lng: ranked.pickup.lng,
      dropoff_address: ranked.dropoff.address,
      dropoff_lat: ranked.dropoff.lat,
      dropoff_lng: ranked.dropoff.lng,
      distance_km: ranked.tripDistanceKm,
      eta_minutes: eta,
      assigned_at: nowIso,
    })
    .select("*")
    .single();

  if (insErr || !created) {
    throw new Error(insErr?.message || "Не удалось назначить курьера.");
  }

  await admin.from("delivery_events").insert({
    delivery_id: created.id,
    event_type: params.autoPick ? "own_courier_auto_assigned" : "own_courier_assigned",
    status_to: "request_sent",
    payload: {
      courierId: courier.id,
      courierName: courier.name,
      payout,
      distanceKm: ranked.tripDistanceKm,
    },
  });

  if (courier.telegram_chat_id) {
    const siteUrl = getSiteUrl();
    const courierCabinetUrl = `${siteUrl}/courier?invite=${encodeURIComponent(
      courier.invite_token
    )}`;
    const fmt = (n: number) => new Intl.NumberFormat("ru-RU").format(n);
    const payLine =
      ranked.order.payment_status === "paid"
        ? "✅ Оплачено онлайн"
        : `💵 К оплате клиентом: <b>${fmt(Number(ranked.order.total_price || 0))} ₸</b> (${
            ranked.order.payment_method || "Наличными"
          })`;

    const msg = [
      `🛵 <b>Новый заказ на доставку · ${ranked.order.order_code}</b>`,
      `Компания: <b>${ranked.business.name}</b> (${ranked.cityName})`,
      ``,
      `🏪 <b>Забрать:</b> ${ranked.pickup.address}`,
      `📍 <b>Отвезти:</b> ${ranked.dropoff.address}`,
      `👤 Клиент: ${ranked.order.client_name} • ${ranked.order.client_phone}`,
      payLine,
      `📏 Маршрут: ~${ranked.tripDistanceKm} км (${eta} мин) • Выплата: <b>${fmt(payout)} ₸</b>`,
    ].join("\n");

    const inlineKeyboard: Record<string, unknown>[][] = [
      [
        {
          text: "✅ Принять заказ",
          callback_data: `courier_act:accept:${created.id}`,
        },
      ],
    ];
    if (siteUrl.startsWith("https://")) {
      inlineKeyboard.push([
        {
          text: "🗺 Открыть карту и навигатор",
          web_app: { url: courierCabinetUrl },
        },
      ]);
    }

    await sendCourierBotMessage(courier.telegram_chat_id, msg, {
      inline_keyboard: inlineKeyboard,
    });
  }

  return { delivery: created, alreadyExisted: false };
}

export async function advanceOwnCourierDeliveryStatus(params: {
  deliveryId: string;
  action: "accept" | "pickup" | "deliver" | "cancel";
  courierId?: string;
  lat?: number | null;
  lng?: number | null;
}) {
  const admin = getSupabaseAdmin();
  const { data: delivery } = await admin
    .from("deliveries")
    .select("*")
    .eq("id", params.deliveryId)
    .maybeSingle();

  if (!delivery) {
    throw new Error("Доставка не найдена.");
  }

  if (
    params.courierId &&
    delivery.courier_id &&
    String(delivery.courier_id) !== String(params.courierId)
  ) {
    throw new Error("Этот заказ назначен другому курьеру.");
  }

  const nowIso = new Date().toISOString();
  let nextStatus = delivery.status;
  const patch: Record<string, unknown> = { updated_at: nowIso };

  if (params.action === "accept") {
    if (["cancelled", "failed", "delivered"].includes(delivery.status)) {
      throw new Error("Невозможно принять завершённый или отменённый заказ.");
    }
    nextStatus = "courier_found";
    patch.status = nextStatus;
    patch.accepted_at = delivery.accepted_at || nowIso;
  } else if (params.action === "pickup") {
    if (["cancelled", "failed", "delivered"].includes(delivery.status)) {
      throw new Error("Заказ уже завершён или отменён.");
    }
    nextStatus = "picked_up";
    patch.status = nextStatus;
    patch.accepted_at = delivery.accepted_at || nowIso;
    patch.picked_up_at = delivery.picked_up_at || nowIso;
  } else if (params.action === "deliver") {
    if (delivery.status === "delivered") {
      return delivery;
    }
    nextStatus = "delivered";
    patch.status = nextStatus;
    patch.accepted_at = delivery.accepted_at || nowIso;
    patch.picked_up_at = delivery.picked_up_at || nowIso;
    patch.delivered_at = nowIso;
  } else if (params.action === "cancel") {
    if (delivery.status === "delivered") {
      throw new Error("Доставленный заказ нельзя отменить.");
    }
    nextStatus = "cancelled";
    patch.status = nextStatus;
  }

  const { data: updated, error: updErr } = await admin
    .from("deliveries")
    .update(patch)
    .eq("id", delivery.id)
    .select("*")
    .single();

  if (updErr || !updated) {
    throw new Error(updErr?.message || "Не удалось обновить статус доставки.");
  }

  if (delivery.courier_id) {
    const { data: courier } = await admin
      .from("business_couriers")
      .select("id, completed_count, total_earned")
      .eq("id", delivery.courier_id)
      .maybeSingle();

    if (courier) {
      const courierPatch: Record<string, unknown> = {};
      if (params.lat != null && params.lng != null) {
        courierPatch.last_lat = params.lat;
        courierPatch.last_lng = params.lng;
        courierPatch.last_location_at = nowIso;
      } else if (params.action === "pickup" && delivery.pickup_lat != null) {
        courierPatch.last_lat = delivery.pickup_lat;
        courierPatch.last_lng = delivery.pickup_lng;
        courierPatch.last_location_at = nowIso;
      } else if (params.action === "deliver" && delivery.dropoff_lat != null) {
        courierPatch.last_lat = delivery.dropoff_lat;
        courierPatch.last_lng = delivery.dropoff_lng;
        courierPatch.last_location_at = nowIso;
      }

      if (params.action === "deliver" && delivery.status !== "delivered") {
        const payout = Math.max(0, Math.round(Number(delivery.courier_payout || 0)));
        courierPatch.completed_count = Number(courier.completed_count || 0) + 1;
        courierPatch.total_earned = Number(courier.total_earned || 0) + payout;
      }

      if (Object.keys(courierPatch).length > 0) {
        await admin
          .from("business_couriers")
          .update(courierPatch)
          .eq("id", courier.id);
      }
    }
  }

  if (params.action === "deliver") {
    await admin
      .from("orders")
      .update({ status: "done" })
      .eq("id", delivery.order_id);
  } else if (params.action === "accept" || params.action === "pickup") {
    await admin
      .from("orders")
      .update({ status: "in_progress" })
      .eq("id", delivery.order_id)
      .eq("status", "new");
  }

  await admin.from("delivery_events").insert({
    delivery_id: delivery.id,
    event_type: `own_courier_${params.action}`,
    status_from: delivery.status,
    status_to: nextStatus,
  });

  const [bizRes, ordRes, chanRes] = await Promise.all([
    admin.from("businesses").select("name").eq("id", delivery.business_id).maybeSingle(),
    admin.from("orders").select("order_code").eq("id", delivery.order_id).maybeSingle(),
    admin
      .from("business_channels")
      .select("owner_telegram_chat_id, telegram_order_recipients")
      .eq("business_id", delivery.business_id)
      .maybeSingle(),
  ]);

  const chatIds = resolveOrderRecipientChatIds(
    chanRes.data?.owner_telegram_chat_id,
    chanRes.data?.telegram_order_recipients
  );
  if (
    chatIds.length > 0 &&
    ordRes.data &&
    ["courier_found", "picked_up", "delivered", "cancelled"].includes(nextStatus)
  ) {
    await notifyDeliveryStatusUpdate({
      chatIds,
      businessName: bizRes.data?.name || "TIYIN OS",
      orderCode: ordRes.data.order_code,
      status: nextStatus,
      courierName: delivery.courier_name || "Курьер",
    });
  }

  return updated;
}
