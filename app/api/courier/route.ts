import { NextRequest, NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { advanceOwnCourierDeliveryStatus } from "@/lib/courierDispatch";
import {
  COURIER_SESSION_COOKIE, COURIER_SESSION_SECONDS, courierUuid,
  readCourierSession, signCourierSession, verifiedCourierMiniAppActor,
} from "@/lib/courierTelegramAuth";
import { getCityGeoPreset } from "@/lib/kzGeo";

export const dynamic = "force-dynamic";

async function buildCourierPayload(courierId: string, authVersion: string) {
  const admin = getSupabaseAdmin();
  const { data: courier } = await admin
    .from("business_couriers")
    .select("id,business_id,name,phone,transport_type,work_zone,work_schedule,payout_per_delivery,is_active,is_online,last_lat,last_lng,completed_count,total_earned")
    .eq("id", courierId)
    .eq("courier_auth_version", authVersion)
    .eq("is_active", true)
    .not("courier_verified_at", "is", null)
    .maybeSingle();

  if (!courier || !courier.is_active) {
    return null;
  }

  const [bizRes, delivRes] = await Promise.all([
    admin
      .from("businesses")
      .select(
        "id, name, city, phone, delivery_pickup_address, delivery_pickup_lat, delivery_pickup_lng, delivery_pickup_entrance, delivery_pickup_phone, delivery_pickup_comment"
      )
      .eq("id", courier.business_id)
      .maybeSingle(),
    admin
      .from("deliveries")
      .select("*")
      .eq("courier_id", courier.id)
      .eq("business_id", courier.business_id)
      .eq("provider", "own_courier")
      .order("created_at", { ascending: false })
      .limit(80),
  ]);

  const biz = bizRes.data;
  const cityPreset = getCityGeoPreset(biz?.city || "Алматы");
  const deliveries = delivRes.data || [];

  const orderIds = Array.from(
    new Set(deliveries.map((d: { order_id?: string }) => d.order_id).filter(Boolean))
  );

  let ordersMap: Record<
    string,
    {
      id: string;
      order_code: string;
      client_name: string;
      client_phone: string;
      comment: string;
      total_price: number;
      payment_method: string;
      payment_status: string;
      items: { name: string; quantity: number; price: number }[];
    }
  > = {};

  if (orderIds.length > 0) {
    const { data: ords } = await admin
      .from("orders")
      .select(
        "id, order_code, client_name, client_phone, comment, total_price, payment_method, payment_status, items"
      )
      .eq("business_id", courier.business_id)
      .in("id", orderIds);
    for (const o of ords || []) {
      ordersMap[o.id] = o;
    }
  }

  const enrichedDeliveries = deliveries.map((d: Record<string, unknown>) => ({
    ...d,
    order: ordersMap[String(d.order_id || "")] || null,
  }));

  return {
    courier,
    business: {
      id: biz?.id || courier.business_id,
      name: biz?.name || "Магазин",
      city: biz?.city || cityPreset.name,
      cityCenter: { lat: cityPreset.lat, lng: cityPreset.lng },
      pickupAddress: biz?.delivery_pickup_address || "",
      pickupLat: biz?.delivery_pickup_lat ?? cityPreset.lat,
      pickupLng: biz?.delivery_pickup_lng ?? cityPreset.lng,
      pickupEntrance: biz?.delivery_pickup_entrance || "",
      pickupPhone: biz?.delivery_pickup_phone || biz?.phone || "",
      pickupComment: biz?.delivery_pickup_comment || "",
    },
    deliveries: enrichedDeliveries,
  };
}

const sessionFields = "id,business_id,telegram_chat_id,courier_auth_version,is_online,name,businesses(name)";

function reply(data: object, status = 200) {
  return NextResponse.json(data, { status, headers: { "Cache-Control": "no-store" } });
}

function setSessionCookie(response: NextResponse, value: string, seconds: number) {
  // Partitioned supports the Telegram Web iframe in browsers that implement CHIPS.
  response.headers.append("Set-Cookie",
    `${COURIER_SESSION_COOKIE}=${value}; Path=/; Max-Age=${seconds}; Secure; HttpOnly; SameSite=None; Partitioned`);
  return response;
}

export async function POST(req: NextRequest) {
  try {
    const origin = new URL(process.env.NEXT_PUBLIC_SITE_URL || "https://tiyin.kz").origin;
    if (req.headers.get("origin") !== origin) {
      return reply({ error: "Запрос должен быть отправлен из кабинета курьера." }, 403);
    }
    const body = await req.json();
    const action = String(body?.action || "session").trim();
    if (action === "logout") return setSessionCookie(reply({ ok: true }), "", 0);
    const denied = () => reply({ error: "Откройте кабинет из курьерского бота Telegram." }, 401);
    const initData = action === "login" ? String(body?.telegramInitData || "") : "";
    const freshActor = initData ? verifiedCourierMiniAppActor(initData) : null;
    const session = freshActor ? null : readCourierSession(req.cookies.get(COURIER_SESSION_COOKIE)?.value);
    const requestedProfile = action === "login" ? String(body?.profileId || "") : "";
    if (requestedProfile && !courierUuid.test(requestedProfile)) return denied();
    if (action === "login" && !freshActor && (
      !session || (requestedProfile && requestedProfile !== session.id) ||
      verifiedCourierMiniAppActor(initData, COURIER_SESSION_SECONDS) !== session.telegramId
    )) return denied();

    const telegramId = freshActor || session?.telegramId;
    if (!telegramId) return denied();
    const profileId = session?.id || requestedProfile;

    const admin = getSupabaseAdmin();
    let query = admin.from("business_couriers").select(sessionFields)
      .eq("telegram_chat_id", telegramId)
      .eq("is_active", true)
      .not("courier_verified_at", "is", null);
    if (profileId) query = query.eq("id", profileId);
    if (session) query = query.eq("business_id", session.businessId).eq("courier_auth_version", session.version);
    const { data: matches, error } = await query.order("created_at", { ascending: false }).limit(20);
    if (error) throw error;
    if (!matches?.length) return denied();
    if (matches.length > 1) {
      return reply({
        profiles: matches.map(profile => {
          const business = profile.businesses as unknown as { name?: string } | null;
          return { id: profile.id, name: business?.name || profile.name };
        }),
      }, 409);
    }
    const courier = matches[0];
    const version = courier.courier_auth_version;
    const signed = freshActor ? signCourierSession({
      id: courier.id, businessId: courier.business_id, telegramId, version,
    }) : null;

    const lat = typeof body?.lat === "number" && Number.isFinite(body.lat) && Math.abs(body.lat) <= 90 ? body.lat : null;
    const lng = typeof body?.lng === "number" && Number.isFinite(body.lng) && Math.abs(body.lng) <= 180 ? body.lng : null;

    if (action === "order_action") {
      const deliveryId = String(body?.deliveryId || "");
      const orderAction: "accept" | "pickup" | "deliver" | "cancel" = body?.orderAction;
      if (!courierUuid.test(deliveryId) || !["accept", "pickup", "deliver", "cancel"].includes(orderAction)) {
        return reply({ error: "Некорректное действие" }, 400);
      }
      await advanceOwnCourierDeliveryStatus({
        deliveryId, action: orderAction,
        actor: { courierId: courier.id, businessId: courier.business_id, authVersion: version },
        lat, lng,
      });
    } else if (["login", "session", "toggle_shift", "heartbeat"].includes(action)) {
      const patch: Record<string, unknown> = {};
      if (action === "toggle_shift") {
        patch.is_online = typeof body?.isOnline === "boolean" ? body.isOnline : !courier.is_online;
      }
      if (lat != null && lng != null) {
        Object.assign(patch, { last_lat: lat, last_lng: lng, last_location_at: new Date().toISOString() });
      }
      if (Object.keys(patch).length > 0) {
        const { error: updateError } = await admin.from("business_couriers").update(patch)
          .eq("id", courier.id).eq("business_id", courier.business_id)
          .eq("courier_auth_version", version).eq("is_active", true);
        if (updateError) throw updateError;
      }
    } else {
      return reply({ error: "Неизвестное действие" }, 400);
    }

    const payload = await buildCourierPayload(courier.id, version);
    if (!payload) return denied();
    const response = reply({ ok: true, ...payload });
    return signed ? setSessionCookie(response, signed, COURIER_SESSION_SECONDS) : response;
  } catch {
    return reply({ error: "Не удалось выполнить операцию в кабинете курьера." }, 500);
  }
}
