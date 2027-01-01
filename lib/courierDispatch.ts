import { orderPickup } from "@/lib/orderPickup";
import { courierCabinetUrl, getCourierBotToken } from "@/lib/courierTelegramAuth";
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
  courier_verified_at: string | null;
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

export async function sendCourierBotMessage(
  chatId: string,
  htmlText: string,
  replyMarkup?: Record<string, unknown>
): Promise<boolean> {
  const token = getCourierBotToken();
  const cleanChatId = String(chatId || "").trim();
  if (!token || !cleanChatId) return false;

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
  signal?: AbortSignal;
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

  const point = await orderPickup(params.businessId, params.orderId);
  const cityName = String(point?.city || business.city || "Алматы").trim();
  const cityPreset = getCityGeoPreset(cityName);

  const rawPickup = (
    point?.address || business.delivery_pickup_address ||
    [cityName, business.address].filter(Boolean).join(", ") ||
    cityName
  ).trim();

  let pickupLat = point ? point.lat : business.delivery_pickup_lat ?? null;
  let pickupLng = point ? point.lng : business.delivery_pickup_lng ?? null;

  if (pickupLat == null || pickupLng == null) {
    const geoA = await geocodeAddressInCity(rawPickup, cityName, params.signal);
    if (point && !geoA) throw new Error("Не удалось определить координаты точки забора заказа.");
    pickupLat = geoA ? geoA.lat : cityPreset.lat;
    pickupLng = geoA ? geoA.lng : cityPreset.lng;
    if (!point) await admin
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

  const geoB = await geocodeAddressInCity(rawDropoff, cityName, params.signal);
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
      address: point || rawPickup.toLowerCase().includes(cityName.toLowerCase())
        ? rawPickup
        : `${cityName}, ${rawPickup}`,
      lat: pickupLat,
      lng: pickupLng,
      entrance: point?.entrance ?? (business.delivery_pickup_entrance || ""),
      phone: point?.phone ?? (business.delivery_pickup_phone || business.phone || ""),
      comment: point?.comment ?? (business.delivery_pickup_comment || ""),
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
  signal?: AbortSignal;
}) {
  const admin = getSupabaseAdmin();
  const geoCtx = await resolveOrderAndStoreGeo(params);

  const [couriersRes, activeDelivRes] = await Promise.all([
    admin
      .from("business_couriers")
      .select("id,business_id,name,phone,transport_type,work_zone,work_schedule,payout_per_delivery,max_concurrent_orders,telegram_chat_id,courier_verified_at,is_active,is_online,last_lat,last_lng,last_location_at,completed_count,total_earned,created_at")
      .eq("business_id", params.businessId)
      .eq("is_active", true)
      .not("courier_verified_at", "is", null)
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

export class CourierReassignmentError extends Error {}

export const reassignableCourierStatuses = ["queued", "request_sent", "courier_found", "picked_up"];

export async function assignOwnCourierToOrder(params: {
  businessId: string;
  orderId: string;
  courierId?: string;
  autoPick?: boolean;
  reassignDeliveryId?: string;
  confirmHandoff?: boolean;
  outbox?: { id: string; claimToken: string };
}) {
  const admin = getSupabaseAdmin();
  const ownWorkspace = process.env.TIYIN_DELIVERY_WORKSPACE === "1";
  let orderStatus: string | undefined;
  if (ownWorkspace) {
    const { data: order, error } = await admin.from("orders").select("delivery_method,status")
      .eq("business_id", params.businessId).eq("id", params.orderId).maybeSingle();
    if (error || !order || order.delivery_method !== "Доставка курьером") {
      throw new CourierReassignmentError("Заказ недоступен для назначения своего курьера.");
    }
    orderStatus = order.status;
  }


  const { data: existingActive, error: existingError } = await admin
    .from("deliveries")
    .select("*")
    .eq("order_id", params.orderId)
    .eq("business_id", params.businessId)
    .not("status", "in", "(cancelled,failed)")
    .maybeSingle();

  if (existingError) throw existingError;
  if (ownWorkspace && existingActive && existingActive.provider !== "own_courier") {
    throw new CourierReassignmentError("Заказ уже находится в другой службе доставки.");
  }
  if (!params.reassignDeliveryId && existingActive) {
    return { delivery: existingActive, alreadyExisted: true };
  }
  if (ownWorkspace && !["new", "in_progress"].includes(orderStatus || "")) {
    throw new CourierReassignmentError("Заказ недоступен для назначения своего курьера.");
  }
  const previous = params.reassignDeliveryId ? existingActive : null;
  if (params.reassignDeliveryId) {
    if (!previous || previous.id !== params.reassignDeliveryId || previous.provider !== "own_courier" ||
        !reassignableCourierStatuses.includes(previous.status)) {
      throw new CourierReassignmentError("Доставка недоступна для переназначения.");
    }
    if (previous.status === "picked_up" && (!params.courierId || params.autoPick || !params.confirmHandoff)) {
      throw new CourierReassignmentError("Выберите нового курьера и подтвердите передачу ему уже забранного заказа.");
    }
    if (previous.courier_id) {
      const { data: previousCourier, error } = await admin.from("business_couriers")
        .select("id").eq("id", previous.courier_id).eq("business_id", params.businessId)
        .eq("is_active", true).not("courier_verified_at", "is", null).maybeSingle();
      if (error) throw error;
      if (previousCourier) throw new CourierReassignmentError("Заказ уже закреплён за активным курьером.");
    }
  }

  const ranked = await rankCouriersForOrder({
    businessId: params.businessId,
    orderId: params.orderId,
    signal: params.outbox ? AbortSignal.timeout(15000) : undefined,
  });

  let selectedCandidate: RankedCourierCandidate | undefined;
  if (params.courierId) {
    selectedCandidate = ranked.candidates.find(
      (c) => c.courier.id === params.courierId
    );
  }
  if (!selectedCandidate && params.autoPick) {
    selectedCandidate = ranked.candidates.find(c => c.canAcceptMore);
    if (!selectedCandidate && !ownWorkspace) {
      selectedCandidate = ranked.candidates.find(c => c.isOnline) || ranked.candidates[0];
    }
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

  const pickedUp = previous?.status === "picked_up";
  const status = pickedUp ? "picked_up" : "request_sent";
  const assignment = {
    courier_id: courier.id,
    courier_name: courier.name,
    courier_phone: courier.phone,
    courier_payout: payout,
    assigned_at: nowIso,
    updated_at: nowIso,
    status,
  };

  const draft = {
    ...assignment,
    order_id: ranked.order.id,
    business_id: ranked.business.id,
    provider: "own_courier",
    provider_price: 0,
    pickup_address: ranked.pickup.address,
    pickup_lat: ranked.pickup.lat,
    pickup_lng: ranked.pickup.lng,
    dropoff_address: ranked.dropoff.address,
    dropoff_lat: ranked.dropoff.lat,
    dropoff_lng: ranked.dropoff.lng,
    distance_km: ranked.tripDistanceKm,
    eta_minutes: eta,
  };

  if (params.outbox) {
    const { error } = await admin.rpc("save_outbox_courier_assignment", {
      p_business: params.businessId, p_job: params.outbox.id, p_token: params.outbox.claimToken,
      p_delivery: draft,
      p_event: { courierId: courier.id, courierName: courier.name, payout, distanceKm: ranked.tripDistanceKm },
    });
    if (error) throw error;
    return { delivery: null, alreadyExisted: false };
  }

  const save = previous
    ? admin.from("deliveries").update({
        ...assignment,
        ...(pickedUp ? {} : { accepted_at: null, picked_up_at: null }),
      })
        .eq("id", previous.id).eq("business_id", params.businessId).eq("order_id", params.orderId)
        .eq("provider", "own_courier").eq("status", previous.status)
        .filter("courier_id", previous.courier_id === null ? "is" : "eq", previous.courier_id)
    : admin.from("deliveries").insert(draft);
  const { data: created, error: insErr } = await save.select("*").maybeSingle();

  if (!previous && insErr?.code === "23505") {
    const { data: winner } = await admin.from("deliveries").select("*")
      .eq("business_id", params.businessId).eq("order_id", params.orderId)
      .not("status", "in", "(cancelled,failed)").maybeSingle();
    if (winner) {
      if (ownWorkspace && winner.provider !== "own_courier") {
        throw new CourierReassignmentError("Заказ уже находится в другой службе доставки.");
      }
      return { delivery: winner, alreadyExisted: true };
    }
  }
  if (insErr) throw insErr;
  if (!created) {
    throw new CourierReassignmentError("Назначение изменилось. Обновите диспетчерскую и проверьте доставку.");
  }

  await admin.from("delivery_events").insert({
    delivery_id: created.id,
    event_type: previous ? "own_courier_reassigned" : params.autoPick ? "own_courier_auto_assigned" : "own_courier_assigned",
    status_from: previous?.status,
    status_to: status,
    payload: {
      courierId: courier.id,
      courierName: courier.name,
      previousCourierId: previous?.courier_id,
      payout,
      distanceKm: ranked.tripDistanceKm,
    },
  });

  const { data: notificationRecipient } = await admin.from("business_couriers")
    .select("telegram_chat_id")
    .eq("id", courier.id)
    .eq("business_id", params.businessId)
    .eq("is_active", true)
    .not("courier_verified_at", "is", null)
    .maybeSingle();
  if (notificationRecipient?.telegram_chat_id) {
    const courierCabinetUrlForProfile = courierCabinetUrl(courier.id);
    const fmt = (n: number) => new Intl.NumberFormat("ru-RU").format(n);
    const payLine =
      ranked.order.payment_status === "paid"
        ? "✅ Оплачено онлайн"
        : `💵 К оплате клиентом: <b>${fmt(Number(ranked.order.total_price || 0))} ₸</b> (${
            ranked.order.payment_method || "Наличными"
          })`;

    const msg = [
      `🛵 <b>${previous ? "Доставка переназначена" : "Новый заказ на доставку"} · ${ranked.order.order_code}</b>`,
      `Компания: <b>${ranked.business.name}</b> (${ranked.cityName})`,
      ``,
      `🏪 <b>Забрать:</b> ${created.pickup_address}`,
      `📍 <b>Отвезти:</b> ${created.dropoff_address}`,
      `👤 Клиент: ${ranked.order.client_name} • ${ranked.order.client_phone}`,
      payLine,
      `📏 Маршрут: ~${created.distance_km ?? ranked.tripDistanceKm} км (${created.eta_minutes ?? eta} мин) • Выплата: <b>${fmt(payout)} ₸</b>`,
    ].join("\n");

    const inlineKeyboard: Record<string, unknown>[][] = [
      [
        {
          text: pickedUp ? "🏁 Передал покупателю" : "✅ Принять заказ",
          callback_data: `courier_act:${pickedUp ? "deliver" : "accept"}:${created.id}`,
        },
      ],
    ];
    if (courierCabinetUrlForProfile.startsWith("https://")) {
      inlineKeyboard.push([
        {
          text: "🗺 Открыть карту и навигатор",
          web_app: { url: courierCabinetUrlForProfile },
        },
      ]);
    }

    await sendCourierBotMessage(notificationRecipient.telegram_chat_id, msg, {
      inline_keyboard: inlineKeyboard,
    });
  }

  return { delivery: created, alreadyExisted: false };
}

type CourierAction = "accept" | "pickup" | "deliver" | "cancel";

const courierTransitions: Record<CourierAction, { from: string[]; to: string }> = {
  accept: { from: ["queued", "request_sent"], to: "courier_found" },
  pickup: { from: ["courier_found"], to: "picked_up" },
  deliver: { from: ["picked_up"], to: "delivered" },
  cancel: { from: ["queued", "request_sent", "courier_found"], to: "cancelled" },
};

export async function advanceOwnCourierDeliveryStatus(params: {
  deliveryId: string;
  action: CourierAction;
  actor: { courierId: string; businessId: string; authVersion: string } | { telegramUserId: string };
  lat?: number | null;
  lng?: number | null;
}) {
  const admin = getSupabaseAdmin();
  const { actor } = params;
  const { data: delivery, error: deliveryError } = await admin
    .from("deliveries")
    .select("*")
    .eq("id", params.deliveryId)
    .eq("provider", "own_courier")
    .maybeSingle();

  if (deliveryError) throw deliveryError;
  const denied = "Доставка не найдена или не назначена этому курьеру.";
  if (!delivery?.courier_id ||
      ("courierId" in actor && (actor.courierId !== delivery.courier_id || actor.businessId !== delivery.business_id))) {
    throw new Error(denied);
  }

  let courierQuery = admin.from("business_couriers")
    .select("id, completed_count, total_earned")
    .eq("id", delivery.courier_id)
    .eq("business_id", delivery.business_id)
    .eq("is_active", true)
    .not("courier_verified_at", "is", null);
  if ("telegramUserId" in actor) {
    courierQuery = courierQuery.eq("telegram_chat_id", actor.telegramUserId);
  } else {
    courierQuery = courierQuery.eq("courier_auth_version", actor.authVersion);
  }
  const { data: courier, error: courierError } = await courierQuery.maybeSingle();
  if (courierError) throw courierError;
  if (!courier) throw new Error(denied);

  const { data: order, error: orderError } = await admin.from("orders")
    .select("order_code")
    .eq("id", delivery.order_id)
    .eq("business_id", delivery.business_id)
    .maybeSingle();
  if (orderError) throw orderError;
  if (!order) throw new Error(denied);

  const transition = courierTransitions[params.action];
  const nextStatus = transition.to;
  if (delivery.status === nextStatus) return delivery;
  if (!transition.from.includes(delivery.status)) {
    throw new Error("Действие недоступно на текущем этапе доставки.");
  }

  const nowIso = new Date().toISOString();
  const patch: Record<string, unknown> = { status: nextStatus, updated_at: nowIso };
  if (params.action === "accept") patch.accepted_at = delivery.accepted_at || nowIso;
  if (params.action === "pickup") patch.picked_up_at = delivery.picked_up_at || nowIso;
  if (params.action === "deliver") patch.delivered_at = nowIso;

  const atomicCompletion = params.action === "deliver" && process.env.TIYIN_DELIVERY_WORKSPACE === "1";
  const { data: updated, error: updErr } = atomicCompletion
    ? await admin.rpc("delivery_complete_own", {
        p_business: delivery.business_id, p_delivery: delivery.id, p_courier: courier.id, p_time: nowIso,
      }).maybeSingle()
    : await admin.from("deliveries")
    .update(patch)
    .eq("id", delivery.id)
    .eq("business_id", delivery.business_id)
    .eq("courier_id", courier.id)
    .eq("provider", "own_courier")
    .eq("status", delivery.status)
    .select("*")
    .maybeSingle();

  if (updErr || !updated?.id) {
    throw new Error(updErr?.message || "Не удалось обновить статус доставки.");
  }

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

  if (params.action === "deliver" && !atomicCompletion && delivery.status !== "delivered") {
    const payout = Math.max(0, Math.round(Number(delivery.courier_payout || 0)));
    courierPatch.completed_count = Number(courier.completed_count || 0) + 1;
    courierPatch.total_earned = Number(courier.total_earned || 0) + payout;
  }

  if (Object.keys(courierPatch).length > 0) {
    await admin
      .from("business_couriers")
      .update(courierPatch)
      .eq("id", courier.id)
      .eq("business_id", delivery.business_id);
  }

  if (params.action === "deliver" && !atomicCompletion) {
    await admin
      .from("orders")
      .update({ status: "done" })
      .eq("id", delivery.order_id)
      .eq("business_id", delivery.business_id);
  } else if (params.action === "accept" || params.action === "pickup") {
    await admin
      .from("orders")
      .update({ status: "in_progress" })
      .eq("id", delivery.order_id)
      .eq("business_id", delivery.business_id)
      .eq("status", "new");
  }

  await admin.from("delivery_events").insert({
    delivery_id: delivery.id,
    event_type: `own_courier_${params.action}`,
    status_from: delivery.status,
    status_to: nextStatus,
  });

  const [bizRes, chanRes] = await Promise.all([
    admin.from("businesses").select("name").eq("id", delivery.business_id).maybeSingle(),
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
    ["courier_found", "picked_up", "delivered", "cancelled"].includes(nextStatus)
  ) {
    await notifyDeliveryStatusUpdate({
      chatIds,
      businessName: bizRes.data?.name || "TIYIN OS",
      orderCode: order.order_code,
      status: nextStatus,
      courierName: delivery.courier_name || "Курьер",
    });
  }

  return updated;
}
