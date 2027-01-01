import { NextRequest, NextResponse } from "next/server";
import crypto from "crypto";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import {
  assignOwnCourierToOrder,
  CourierReassignmentError,
  sendCourierBotMessage,
  rankCouriersForOrder,
  reassignableCourierStatuses,
} from "@/lib/courierDispatch";
import { geocodeAddressInCity, getCityGeoPreset } from "@/lib/kzGeo";

import { COURIER_INVITE_SECONDS, courierCabinetUrl, courierHash, courierInviteLink, courierUuid } from "@/lib/courierTelegramAuth";

import { dispatchPeriods, readDispatchOverview, type DispatchPeriod } from "@/lib/deliveryDispatchOverview";

const courierFields = "id,name,phone,transport_type,work_zone,work_schedule,payout_per_delivery,max_concurrent_orders,is_active,is_online,last_lat,last_lng,completed_count,total_earned,created_at,courier_invite_expires_at,courier_pending_telegram_id,courier_verified_at";
const clearInvitation = {
  courier_invite_hash: null,
  courier_invite_expires_at: null,
  courier_pending_telegram_id: null,
  courier_confirmation_hash: null,
  courier_confirmation_attempts: 0,
};

function newInvitation() {
  const token = crypto.randomBytes(24).toString("base64url");
  return {
    link: courierInviteLink(token),
    fields: {
      ...clearInvitation,
      courier_invite_hash: courierHash(token),
      courier_invite_expires_at: new Date(Date.now() + COURIER_INVITE_SECONDS * 1000).toISOString(),
    },
  };
}

function courierView<T extends { courier_pending_telegram_id: string | null }>(row: T) {
  const { courier_pending_telegram_id, ...publicFields } = row;
  return { ...publicFields, courier_confirmation_pending: Boolean(courier_pending_telegram_id) };
}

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

function validPayout(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 && value <= 2147483647;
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

function earningsSince(period: string): string | undefined {
  const day = 86400000;
  const now = Date.now();
  const offset = 5 * 3600000;
  const since = period === "today" ? Math.floor((now + offset) / day) * day - offset
    : period === "7d" ? now - 7 * day : period === "30d" ? now - 30 * day : undefined;
  return since === undefined ? undefined : new Date(since).toISOString();
}

export async function GET(req: NextRequest) {
  try {
    const owned = await getOwnedBusiness(req);
    if (!owned) {
      return NextResponse.json({ error: "Требуется авторизация" }, { status: 401 });
    }

    const { admin, business } = owned;
    const app = req.nextUrl?.searchParams.get("app") || null;
    const unified = process.env.TIYIN_DELIVERY_WORKSPACE === "1";
    if (req.nextUrl?.searchParams.get("resource") === "dispatch-overview") {
      const period = req.nextUrl.searchParams.get("period") ?? "today";
      if (!dispatchPeriods.includes(period as DispatchPeriod)) {
        return NextResponse.json({ error: "Неверный период" }, { status: 400 });
      }
      const overview = await readDispatchOverview(admin, business.id, period as DispatchPeriod);
      return NextResponse.json(overview, { headers: { "Cache-Control": "private, no-store" } });
    }
    const resource = req.nextUrl?.searchParams.get("resource");
    if (resource === "courier-earnings" || resource === "courier-history" || (unified && resource === "payroll")) {
      const courier = req.nextUrl.searchParams.get("courier");
      const period = req.nextUrl.searchParams.get("period") ?? (resource === "payroll" ? "all" : "today");
      const since = earningsSince(period);
      const unassigned = resource === "courier-history" && courier === "unassigned";
      if ((courier && !unassigned && !courierUuid.test(courier)) || (!since && !(resource === "payroll" && period === "all"))) {
        return NextResponse.json({ error: "Неверные параметры расчёта" }, { status: 400 });
      }
      const headers = { "Cache-Control": "private, no-store" };
      if (resource === "courier-earnings") {
        const { data, error } = await admin.rpc("delivery_courier_earnings", { p_business: business.id, p_since: since });
        return error ? NextResponse.json({ error: "Заработок недоступен" }, { status: 500 }) : NextResponse.json(data, { headers });
      }
      if (resource === "courier-history") {
        const offset = Number(req.nextUrl.searchParams.get("offset") ?? 0);
        if (!Number.isSafeInteger(offset) || offset < 0 || offset > 2147483617) {
          return NextResponse.json({ error: "Неверный номер страницы" }, { status: 400 });
        }
        const pageSize = 30;
        let query = admin.from("deliveries")
          .select("id,courier_name,courier_payout,delivered_at,created_at,order:orders!deliveries_order_id_fkey(order_code)")
          .eq("business_id", business.id).eq("order.business_id", business.id)
          .eq("provider", "own_courier").eq("status", "delivered")
          .or(`delivered_at.gte.${since},and(delivered_at.is.null,created_at.gte.${since})`)
          .order("delivered_at", { ascending: false, nullsFirst: false })
          .order("created_at", { ascending: false }).order("id")
          .range(offset, offset + pageSize);
        if (unassigned) query = query.is("courier_id", null);
        else if (courier) query = query.eq("courier_id", courier);
        const { data, error } = await query;
        return error ? NextResponse.json({ error: "История недоступна" }, { status: 500 }) :
          NextResponse.json({ rows: data.slice(0, pageSize), nextOffset: data.length > pageSize ? offset + pageSize : null }, { headers });
      }
      const { data, error } = await admin.rpc("delivery_own_payroll", {
        p_business: business.id, p_courier: courier, p_from: since ?? null,
      });
      return error ? NextResponse.json({ error: "Сумма выплат недоступна" }, { status: 500 })
        : NextResponse.json(data, { headers });
    }
    if (app && (!unified || !courierUuid.test(app))) {
      return NextResponse.json({ error: "Приложение недоступно" }, { status: 404 });
    }
    const workspace = unified
      ? await admin.rpc("delivery_own_workspace", { p_business: business.id, p_app: app })
      : { data: null, error: null };
    if (workspace.error?.code === "P0002") {
      return NextResponse.json({ error: "Приложение недоступно" }, { status: 404 });
    }
    if (workspace.error || (unified && !workspace.data)) throw new Error("Справочник доставки недоступен");
    const scoped = workspace.data;
    const [couriersRes, deliveriesRes, activeOwnRes, deliveryOrdersRes] = await Promise.all([
      admin
        .from("business_couriers")
        .select(courierFields)
        .eq("business_id", business.id).is("archived_at", null)
        .order("created_at", { ascending: true }),
      scoped ? { data: scoped.deliveries, error: null } : admin
        .from("deliveries")
        .select("*")
        .eq("business_id", business.id)
        .order("created_at", { ascending: false })
        .limit(150),
      scoped ? { data: [], error: null } : admin
        .from("deliveries")
        .select("*")
        .eq("business_id", business.id)
        .eq("provider", "own_courier")
        .in("status", reassignableCourierStatuses)
        .order("updated_at", { ascending: false }),
      scoped ? { data: scoped.pending, error: null } : admin
        .from("orders")
        .select(
          "id, order_code, client_name, client_phone, delivery_address, comment, total_price, payment_method, payment_status, status, items, created_at, delivery_fee, source"
        )
        .eq("business_id", business.id)
        .eq("delivery_method", "Доставка курьером")
        .in("status", ["new", "in_progress"])
        .order("created_at", { ascending: false })
        .limit(60),
    ]);

    const readError = couriersRes.error || deliveriesRes.error || activeOwnRes.error || deliveryOrdersRes.error;
    if (readError) throw readError;
    const allDeliveries = Array.from(new Map(
      [...(deliveriesRes.data || []), ...(activeOwnRes.data || [])].map(d => [d.id, d])
    ).values());
    const activeCouriers = new Set((couriersRes.data || [])
      .filter(c => c.is_active && c.courier_verified_at).map(c => c.id));
    const reassignable = scoped
      ? allDeliveries.filter(d => d.provider === "own_courier" && reassignableCourierStatuses.includes(d.status))
      : (activeOwnRes.data || []);
    const needsReassignment = reassignable.filter(
      d => !d.courier_id || !activeCouriers.has(d.courier_id)
    );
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

    const { data: relatedOrders, error: relatedError } = scoped ? { data: scoped.orders, error: null } : orderIds.length
      ? await admin.from("orders")
          .select("id, order_code, client_name, client_phone, delivery_address, comment, total_price, payment_method, payment_status, status, items, created_at, delivery_fee, source")
          .eq("business_id", business.id)
          .in("id", orderIds)
      : { data: [], error: null };
    if (relatedError) throw relatedError;
    const ordersMap = new Map<string, Record<string, unknown>>(
      (relatedOrders || []).map((order: { id: string }) => [order.id, order]),
    );
    // The legacy workspace RPC predates the price shown on dispatch cards.
    const pendingIds = [...new Set([
      ...pendingOrders.map((order: { id: string }) => order.id),
      ...needsReassignment.map(delivery => delivery.order_id),
    ])];
    const fees = new Map<string, number | null>();
    if (scoped && pendingIds.length) {
      const { data, error } = await admin.from("orders").select("id,delivery_fee")
        .eq("business_id", business.id).in("id", pendingIds);
      if (error) throw error;
      for (const row of data) fees.set(row.id, row.delivery_fee);
    }
    const reassignments = needsReassignment.flatMap(delivery => {
      const order = ordersMap.get(delivery.order_id);
      return order ? [{
        ...order,
        delivery_fee: fees.get(delivery.order_id) ?? order.delivery_fee,
        delivery_app: delivery.delivery_app ?? order.delivery_app,
        delivery_source: delivery.delivery_source ?? order.delivery_source ?? (order.source === "invoice" ? "tiyin_pay" : null),
        order_pickup: delivery.order_pickup ?? order.order_pickup,
        reassignDeliveryId: delivery.id, handoffRequired: delivery.status === "picked_up",
      }] : [];
    });

    const enrichedOwnDeliveries = ownDeliveries.map((d: Record<string, unknown>) => ({
      ...d,
      order: ordersMap.get(String(d.order_id || "")) || null,
      delivery_source: d.delivery_source ?? (ordersMap.get(String(d.order_id || ""))?.source === "invoice" ? "tiyin_pay" : null),
    }));

    return NextResponse.json({
      ok: true,
      businessId: business.id,
      ...(scoped ? { apps: scoped.apps, overview: scoped.overview } : {}),
      businessName: business.name || "TIYIN OS",
      businessSlug: business.slug,
      hasYandexApi: Boolean(business.delivery_api_enabled),
      hasPayDelivery: Boolean(business.invoice_delivery_enabled && business.delivery_enabled),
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
      couriers: (couriersRes.data || []).map(courierView),
      deliveries: enrichedOwnDeliveries,
      pendingOrders: [...reassignments, ...pendingOrders.map((order: { id: string; delivery_fee?: number | null; source?: string }) => ({
        ...(order.source === "invoice" ? { delivery_source: "tiyin_pay" } : {}),
        ...order, delivery_fee: fees.get(order.id) ?? order.delivery_fee,
      }))],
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
      const reassignDeliveryId = String(body?.reassignDeliveryId || "").trim() || undefined;
      const autoPick = Boolean(body?.autoPick) || !courierId;
      if (!courierUuid.test(orderId) || (reassignDeliveryId && !courierUuid.test(reassignDeliveryId))) {
        return NextResponse.json({ error: "Укажите заказ" }, { status: 400 });
      }
      const res = await assignOwnCourierToOrder({
        businessId: business.id,
        orderId,
        courierId,
        autoPick,
        reassignDeliveryId,
        confirmHandoff: body?.confirmHandoff === true,
      });
      return NextResponse.json({ ok: true, ...res });
    }

    if (action === "save_dispatch_preferences") {
      const mode = body.courier_dispatch_mode;
      const payout = body.courier_default_payout;
      if (!["manual", "auto"].includes(mode) || (payout !== undefined && !validPayout(payout))) {
        return NextResponse.json({ error: "Проверьте режим и сумму выплаты" }, { status: 400 });
      }
      const { error } = await admin.from("businesses")
        .update({ courier_dispatch_mode: mode, ...(payout !== undefined ? { courier_default_payout: payout } : {}) }).eq("id", business.id);
      return error ? NextResponse.json({ error: "Не удалось сохранить настройки" }, { status: 500 }) : NextResponse.json({ ok: true });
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
    const payoutPerDelivery = body?.payout_per_delivery ?? business.courier_default_payout ?? 800;
    if (!validPayout(payoutPerDelivery)) {
      return NextResponse.json({ error: "Укажите целую неотрицательную ставку" }, { status: 400 });
    }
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

    const invitation = newInvitation();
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
        invite_token: crypto.randomUUID(),
        ...invitation.fields,
        is_active: true,
        is_online: false,
      })
      .select(courierFields)
      .single();

    if (insErr || !created) {
      return NextResponse.json(
        { error: insErr?.message || "Не удалось добавить курьера" },
        { status: 500 }
      );
    }

    return NextResponse.json({ ok: true, courier: courierView(created), invitation: invitation.link }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    if (err instanceof CourierReassignmentError) {
      return NextResponse.json({ error: err.message }, { status: 409 });
    }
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

    if (!courierUuid.test(courierId)) {
      return NextResponse.json({ error: "Некорректный идентификатор курьера" }, { status: 400 });
    }
    const { admin, business } = owned;
    const action = body?.action;
    if (action === "confirm_invite") {
      const code = String(body?.confirmationCode || "").trim().toLowerCase();
      if (!/^[0-9a-f]{10}$/.test(code)) {
        return NextResponse.json({ error: "Введите код из сообщения курьера." }, { status: 400 });
      }
      const { data: confirmed, error } = await admin.rpc("confirm_courier_invite", {
        p_business_id: business.id, p_courier_id: courierId, p_confirmation_hash: courierHash(code),
      }).maybeSingle<{ courier_id: string; telegram_id: string }>();
      if (error) throw error;
      if (!confirmed) {
        return NextResponse.json({ error: "Код неверен или приглашение больше не действует. После пяти неверных попыток выдайте новое приглашение." }, { status: 409 });
      }
      await sendCourierBotMessage(confirmed.telegram_id, "Владелец подтвердил привязку. Откройте кабинет курьера.", {
        inline_keyboard: [[{ text: "Открыть кабинет", web_app: { url: courierCabinetUrl(confirmed.courier_id) } }]],
      });
      return NextResponse.json({ ok: true });
    }

    if (action === "issue_invite" || action === "revoke_invite" || action === "reset_binding") {
      const invitation = action === "issue_invite" ? newInvitation() : null;
      const patch = invitation?.fields ?? (action === "reset_binding"
        ? { ...clearInvitation, telegram_chat_id: "", courier_verified_at: null,
            courier_auth_version: crypto.randomUUID(), is_online: false }
        : clearInvitation);
      let query = admin.from("business_couriers").update(patch)
        .eq("id", courierId).eq("business_id", business.id).is("archived_at", null);
      if (invitation) query = query.eq("is_active", true).is("courier_verified_at", null);
      const { data: updated, error } = await query.select(courierFields).maybeSingle();
      if (error) throw error;
      if (!updated) return NextResponse.json({ error: "Действие недоступно для этого профиля." }, { status: 409 });
      return NextResponse.json(
        { ok: true, courier: courierView(updated), invitation: invitation?.link },
        { headers: { "Cache-Control": "no-store" } }
      );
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
      if (!validPayout(body.payout_per_delivery)) {
        return NextResponse.json({ error: "Укажите целую неотрицательную ставку" }, { status: 400 });
      }
      patch.payout_per_delivery = body.payout_per_delivery;
    }
    if (typeof body?.is_active === "boolean") {
      patch.is_active = body.is_active;
      if (!body.is_active) Object.assign(patch, clearInvitation, {
        is_online: false,
        courier_auth_version: crypto.randomUUID(),
      });
    }
    if (body?.is_active !== false && typeof body?.is_online === "boolean") {
      patch.is_online = body.is_online;
    }

    const { data: updated, error } = await admin
      .from("business_couriers")
      .update(patch)
      .eq("id", courierId)
      .eq("business_id", business.id).is("archived_at", null)
      .select(courierFields)
      .maybeSingle();

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }
    if (!updated) return NextResponse.json({ error: "Курьер недоступен" }, { status: 404 });

    return NextResponse.json({ ok: true, courier: courierView(updated) });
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
    if (!courierUuid.test(courierId)) {
      return NextResponse.json({ error: "Некорректный идентификатор курьера" }, { status: 400 });
    }

    const { admin, business } = owned;
    const { data, error } = await admin.from("business_couriers")
      .update({ ...clearInvitation, archived_at: new Date().toISOString(),
        is_active: false, is_online: false, courier_auth_version: crypto.randomUUID() })
      .eq("id", courierId).eq("business_id", business.id).is("archived_at", null)
      .select("id").maybeSingle();
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    if (!data) return NextResponse.json({ error: "Курьер недоступен" }, { status: 404 });
    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Ошибка удаления курьера" },
      { status: 500 }
    );
  }
}
