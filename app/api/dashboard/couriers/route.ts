import { NextRequest, NextResponse } from "next/server";
import crypto from "crypto";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import {
  assignOwnCourierToOrder,
  rankCouriersForOrder,
} from "@/lib/courierDispatch";
import { geocodeAddressInCity, getCityGeoPreset } from "@/lib/kzGeo";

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

async function getOwnedBusiness(req: NextRequest) {
  const authHeader = req.headers.get("authorization") || "";
  const token = authHeader.replace(/^Bearer\s+/i, "").trim();
  if (!token) return null;

  const admin = getSupabaseAdmin();
  const { data: userRes, error: userErr } = await admin.auth.getUser(token);
  if (userErr || !userRes.user) return null;

  const { data: biz } = await admin
    .from("businesses")
    .select("*")
    .eq("owner_id", userRes.user.id)
    .maybeSingle();

  if (!biz) return null;
  return { admin, business: biz };
}

export async function GET(req: NextRequest) {
  try {
    const owned = await getOwnedBusiness(req);
    if (!owned) {
      return NextResponse.json({ error: "Требуется авторизация" }, { status: 401 });
    }

    const { admin, business } = owned;
    const [couriersRes, deliveriesRes, deliveryOrdersRes] = await Promise.all([
      admin
        .from("business_couriers")
        .select("*")
        .eq("business_id", business.id)
        .order("created_at", { ascending: true }),
      admin
        .from("deliveries")
        .select("*")
        .eq("business_id", business.id)
        .order("created_at", { ascending: false })
        .limit(150),
      admin
        .from("orders")
        .select(
          "id, order_code, client_name, client_phone, delivery_address, comment, total_price, payment_method, payment_status, status, items, created_at"
        )
        .eq("business_id", business.id)
        .eq("delivery_method", "Доставка курьером")
        .in("status", ["new", "in_progress"])
        .order("created_at", { ascending: false })
        .limit(60),
    ]);

    const allDeliveries = deliveriesRes.data || [];
    const ownDeliveries = allDeliveries.filter(
      (d: { provider?: string }) => d.provider === "own_courier"
    );

    const activeDeliveryOrderIds = new Set(
      allDeliveries
        .filter((d: { status?: string }) => !["cancelled", "failed"].includes(String(d.status || "")))
        .map((d: { order_id?: string }) => String(d.order_id || ""))
    );

    const pendingOrders = (deliveryOrdersRes.data || []).filter(
      (o: { id: string }) => !activeDeliveryOrderIds.has(String(o.id))
    );

    const orderIds = Array.from(
      new Set(allDeliveries.map((d: { order_id?: string }) => d.order_id).filter(Boolean))
    );

    let ordersMap: Record<
      string,
      {
        order_code: string;
        client_name: string;
        client_phone: string;
        total_price: number;
        payment_method: string;
        payment_status: string;
      }
    > = {};

    if (orderIds.length > 0) {
      const { data: ords } = await admin
        .from("orders")
        .select("id, order_code, client_name, client_phone, total_price, payment_method, payment_status")
        .in("id", orderIds);
      for (const o of ords || []) {
        ordersMap[o.id] = o;
      }
    }

    const enrichedOwnDeliveries = ownDeliveries.map((d: Record<string, unknown>) => ({
      ...d,
      order: ordersMap[String(d.order_id || "")] || null,
    }));

    return NextResponse.json({
      ok: true,
      businessName: business.name || "TIYIN OS",
      hasYandexApi: Boolean(business.delivery_api_enabled),
      settings: {
        city: business.city || "Алматы",
        delivery_pickup_address: business.delivery_pickup_address || "",
        delivery_pickup_lat: business.delivery_pickup_lat ?? null,
        delivery_pickup_lng: business.delivery_pickup_lng ?? null,
        delivery_pickup_entrance: business.delivery_pickup_entrance || "",
        delivery_pickup_phone: business.delivery_pickup_phone || business.phone || "",
        delivery_pickup_comment: business.delivery_pickup_comment || "",
        courier_dispatch_mode:
          business.courier_dispatch_mode === "auto" ? "auto" : "manual",
        courier_default_payout: Number(business.courier_default_payout ?? 800),
      },
      couriers: couriersRes.data || [],
      deliveries: enrichedOwnDeliveries,
      pendingOrders,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Ошибка загрузки TIYIN Доставки" },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const owned = await getOwnedBusiness(req);
    if (!owned) {
      return NextResponse.json({ error: "Требуется авторизация" }, { status: 401 });
    }

    const body = await req.json();
    const action = String(body?.action || "create_courier").trim();
    const { admin, business } = owned;

    if (action === "rank_for_order") {
      const orderId = String(body?.orderId || "").trim();
      if (!orderId) {
        return NextResponse.json({ error: "Укажите заказ" }, { status: 400 });
      }
      const ranked = await rankCouriersForOrder({
        businessId: business.id,
        orderId,
      });
      return NextResponse.json({
        ok: true,
        cityName: ranked.cityName,
        tripDistanceKm: ranked.tripDistanceKm,
        etaMinutes: ranked.etaMinutes,
        pickupAddress: ranked.pickup.address,
        dropoffAddress: ranked.dropoff.address,
        candidates: ranked.candidates,
      });
    }

    if (action === "assign_order") {
      const orderId = String(body?.orderId || "").trim();
      const courierId = String(body?.courierId || "").trim() || undefined;
      const autoPick = Boolean(body?.autoPick) || !courierId;
      if (!orderId) {
        return NextResponse.json({ error: "Укажите заказ" }, { status: 400 });
      }
      const res = await assignOwnCourierToOrder({
        businessId: business.id,
        orderId,
        courierId,
        autoPick,
      });
      return NextResponse.json({ ok: true, ...res });
    }

    if (action === "save_city_and_pickup") {
      const city = String(body?.city || business.city || "Алматы").trim();
      const pickupAddress = String(body?.delivery_pickup_address || "").trim();
      const pickupEntrance = String(body?.delivery_pickup_entrance || "").trim();
      const pickupPhone = String(body?.delivery_pickup_phone || "").trim();
      const pickupComment = String(body?.delivery_pickup_comment || "").trim();
      const dispatchMode =
        body?.courier_dispatch_mode === "auto" ? "auto" : "manual";
      const defaultPayout = Math.max(
        0,
        Math.round(Number(body?.courier_default_payout ?? 800))
      );

      let lat =
        body?.delivery_pickup_lat != null && body?.delivery_pickup_lat !== ""
          ? Number(body.delivery_pickup_lat)
          : null;
      let lng =
        body?.delivery_pickup_lng != null && body?.delivery_pickup_lng !== ""
          ? Number(body.delivery_pickup_lng)
          : null;

      if (pickupAddress && (lat == null || lng == null || body?.forceGeocode)) {
        const geo = await geocodeAddressInCity(pickupAddress, city);
        if (geo) {
          lat = geo.lat;
          lng = geo.lng;
        } else {
          const preset = getCityGeoPreset(city);
          lat = preset.lat;
          lng = preset.lng;
        }
      }

      const { error: updErr } = await admin
        .from("businesses")
        .update({
          city,
          delivery_pickup_address: pickupAddress,
          delivery_pickup_lat: lat,
          delivery_pickup_lng: lng,
          delivery_pickup_entrance: pickupEntrance,
          delivery_pickup_phone: pickupPhone,
          delivery_pickup_comment: pickupComment,
          courier_dispatch_mode: dispatchMode,
          courier_default_payout: defaultPayout,
        })
        .eq("id", business.id);

      if (updErr) {
        return NextResponse.json({ error: updErr.message }, { status: 500 });
      }

      return NextResponse.json({
        ok: true,
        settings: {
          city,
          delivery_pickup_address: pickupAddress,
          delivery_pickup_lat: lat,
          delivery_pickup_lng: lng,
          delivery_pickup_entrance: pickupEntrance,
          delivery_pickup_phone: pickupPhone,
          delivery_pickup_comment: pickupComment,
          courier_dispatch_mode: dispatchMode,
          courier_default_payout: defaultPayout,
        },
      });
    }

    const name = String(body?.name || "").trim();
    const phone = normalizeKzPhone(String(body?.phone || "").trim());
    const transportType = ["car", "moto", "bicycle", "foot"].includes(
      body?.transport_type
    )
      ? body.transport_type
      : "car";
    const workZone = String(body?.work_zone || "Весь город").trim() || "Весь город";
    const workSchedule =
      String(body?.work_schedule || "10:00 – 22:00").trim() || "10:00 – 22:00";
    const payoutPerDelivery = Math.max(
      0,
      Math.round(
        Number(
          body?.payout_per_delivery ?? business.courier_default_payout ?? 800
        )
      )
    );
    const maxConcurrent = Math.min(
      10,
      Math.max(1, Math.round(Number(body?.max_concurrent_orders ?? 3)))
    );

    if (!name || !phone) {
      return NextResponse.json(
        { error: "Укажите имя и номер телефона курьера" },
        { status: 400 }
      );
    }

    const inviteToken = crypto.randomBytes(12).toString("hex");
    const { data: created, error: insErr } = await admin
      .from("business_couriers")
      .insert({
        business_id: business.id,
        name,
        phone,
        transport_type: transportType,
        work_zone: workZone,
        work_schedule: workSchedule,
        payout_per_delivery: payoutPerDelivery,
        max_concurrent_orders: maxConcurrent,
        invite_token: inviteToken,
        is_active: true,
        is_online: false,
      })
      .select("*")
      .single();

    if (insErr || !created) {
      return NextResponse.json(
        { error: insErr?.message || "Не удалось добавить курьера" },
        { status: 500 }
      );
    }

    return NextResponse.json({ ok: true, courier: created });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Ошибка операции с курьером" },
      { status: 500 }
    );
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const owned = await getOwnedBusiness(req);
    if (!owned) {
      return NextResponse.json({ error: "Требуется авторизация" }, { status: 401 });
    }

    const body = await req.json();
    const courierId = String(body?.courierId || "").trim();
    if (!courierId) {
      return NextResponse.json({ error: "Укажите курьера" }, { status: 400 });
    }

    const patch: Record<string, unknown> = {};
    if (typeof body?.name === "string" && body.name.trim()) {
      patch.name = body.name.trim();
    }
    if (typeof body?.phone === "string" && body.phone.trim()) {
      patch.phone = normalizeKzPhone(body.phone.trim());
    }
    if (["car", "moto", "bicycle", "foot"].includes(body?.transport_type)) {
      patch.transport_type = body.transport_type;
    }
    if (typeof body?.work_zone === "string") {
      patch.work_zone = body.work_zone.trim() || "Весь город";
    }
    if (typeof body?.work_schedule === "string") {
      patch.work_schedule = body.work_schedule.trim() || "10:00 – 22:00";
    }
    if (body?.payout_per_delivery !== undefined) {
      patch.payout_per_delivery = Math.max(
        0,
        Math.round(Number(body.payout_per_delivery))
      );
    }
    if (typeof body?.is_active === "boolean") {
      patch.is_active = body.is_active;
      if (!body.is_active) patch.is_online = false;
    }
    if (typeof body?.is_online === "boolean") {
      patch.is_online = body.is_online;
    }

    const { admin, business } = owned;
    const { data: updated, error } = await admin
      .from("business_couriers")
      .update(patch)
      .eq("id", courierId)
      .eq("business_id", business.id)
      .select("*")
      .single();

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    return NextResponse.json({ ok: true, courier: updated });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Ошибка обновления курьера" },
      { status: 500 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const owned = await getOwnedBusiness(req);
    if (!owned) {
      return NextResponse.json({ error: "Требуется авторизация" }, { status: 401 });
    }

    const courierId = String(req.nextUrl.searchParams.get("courierId") || "").trim();
    if (!courierId) {
      return NextResponse.json({ error: "Укажите курьера" }, { status: 400 });
    }

    const { admin, business } = owned;
    const { error } = await admin
      .from("business_couriers")
      .delete()
      .eq("id", courierId)
      .eq("business_id", business.id);

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Ошибка удаления курьера" },
      { status: 500 }
    );
  }
}
