import { NextRequest, NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { advanceOwnCourierDeliveryStatus } from "@/lib/courierDispatch";
import { getCityGeoPreset } from "@/lib/kzGeo";

export const dynamic = "force-dynamic";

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

async function buildCourierPayload(courierId: string) {
  const admin = getSupabaseAdmin();
  const { data: courier } = await admin
    .from("business_couriers")
    .select("*")
    .eq("id", courierId)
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

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const action = String(body?.action || "session").trim();
    const inviteToken = String(body?.inviteToken || "").trim();
    const rawPhone = String(body?.phone || "").trim();
    const telegramChatId = String(body?.telegramChatId || "").trim();
    const lat =
      body?.lat != null && Number.isFinite(Number(body.lat))
        ? Number(body.lat)
        : null;
    const lng =
      body?.lng != null && Number.isFinite(Number(body.lng))
        ? Number(body.lng)
        : null;

    const admin = getSupabaseAdmin();

    if (action === "login" || action === "session") {
      let courierRow: Record<string, unknown> | null = null;

      if (inviteToken) {
        const { data } = await admin
          .from("business_couriers")
          .select("*")
          .eq("invite_token", inviteToken)
          .eq("is_active", true)
          .maybeSingle();
        courierRow = data;
      }

      if (!courierRow && telegramChatId) {
        const { data } = await admin
          .from("business_couriers")
          .select("*")
          .eq("telegram_chat_id", telegramChatId)
          .eq("is_active", true)
          .order("created_at", { ascending: false })
          .limit(1)
          .maybeSingle();
        courierRow = data;
      }

      if (!courierRow && rawPhone) {
        const normPhone = normalizeKzPhone(rawPhone);
        const { data } = await admin
          .from("business_couriers")
          .select("*")
          .eq("phone", normPhone)
          .eq("is_active", true)
          .order("created_at", { ascending: false })
          .limit(1)
          .maybeSingle();
        courierRow = data;
      }

      if (!courierRow) {
        return NextResponse.json(
          {
            error:
              "Курьер не найден. Проверьте ссылку-приглашение или номер телефона, указанный владельцем магазина.",
          },
          { status: 404 }
        );
      }

      const patch: Record<string, unknown> = {};
      if (telegramChatId && courierRow.telegram_chat_id !== telegramChatId) {
        patch.telegram_chat_id = telegramChatId;
      }
      if (lat != null && lng != null) {
        patch.last_lat = lat;
        patch.last_lng = lng;
        patch.last_location_at = new Date().toISOString();
      }
      if (Object.keys(patch).length > 0) {
        await admin
          .from("business_couriers")
          .update(patch)
          .eq("id", String(courierRow.id));
      }

      const payload = await buildCourierPayload(String(courierRow.id));
      if (!payload) {
        return NextResponse.json({ error: "Профиль курьера отключён" }, { status: 403 });
      }
      return NextResponse.json({ ok: true, ...payload });
    }

    if (!inviteToken) {
      return NextResponse.json({ error: "Требуется авторизация курьера" }, { status: 401 });
    }

    const { data: courier } = await admin
      .from("business_couriers")
      .select("*")
      .eq("invite_token", inviteToken)
      .eq("is_active", true)
      .maybeSingle();

    if (!courier) {
      return NextResponse.json({ error: "Профиль курьера не найден" }, { status: 401 });
    }

    if (action === "toggle_shift") {
      const nextOnline =
        typeof body?.isOnline === "boolean" ? body.isOnline : !courier.is_online;
      const patch: Record<string, unknown> = { is_online: nextOnline };
      if (lat != null && lng != null) {
        patch.last_lat = lat;
        patch.last_lng = lng;
        patch.last_location_at = new Date().toISOString();
      }
      await admin
        .from("business_couriers")
        .update(patch)
        .eq("id", courier.id);

      const payload = await buildCourierPayload(courier.id);
      return NextResponse.json({ ok: true, ...payload });
    }

    if (action === "heartbeat") {
      if (lat != null && lng != null) {
        await admin
          .from("business_couriers")
          .update({
            last_lat: lat,
            last_lng: lng,
            last_location_at: new Date().toISOString(),
          })
          .eq("id", courier.id);
      }
      const payload = await buildCourierPayload(courier.id);
      return NextResponse.json({ ok: true, ...payload });
    }

    if (action === "order_action") {
      const deliveryId = String(body?.deliveryId || "").trim();
      const orderAction = String(body?.orderAction || "").trim() as
        | "accept"
        | "pickup"
        | "deliver"
        | "cancel";

      if (!deliveryId || !["accept", "pickup", "deliver", "cancel"].includes(orderAction)) {
        return NextResponse.json({ error: "Некорректное действие" }, { status: 400 });
      }

      await advanceOwnCourierDeliveryStatus({
        deliveryId,
        action: orderAction,
        courierId: courier.id,
        lat,
        lng,
      });

      const payload = await buildCourierPayload(courier.id);
      return NextResponse.json({ ok: true, ...payload });
    }

    return NextResponse.json({ error: "Неизвестное действие" }, { status: 400 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Ошибка кабинета курьера" },
      { status: 500 }
    );
  }
}
