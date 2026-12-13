import { NextRequest } from "next/server";
import { accessJson, accessOrders, resolveOrderBusiness, sameOrigin, uuid } from "@/lib/orderAccess";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";

type Context = { params: Promise<{ code: string }> };

async function authorized(req: NextRequest, id: string, action: "track" | "rate") {
  if (!uuid.test(id)) return null;
  const business = await resolveOrderBusiness(req.nextUrl.searchParams.get("shop"));
  if (!business) return null;
  const [order] = await accessOrders(req, business.id, action, id);
  return order ? { business, order } : null;
}

export async function GET(req: NextRequest, { params }: Context) {
  try {
    const access = await authorized(req, (await params).code, "track");
    if (!access) return accessJson({ ok: false, error: "Заказ недоступен. Откройте витрину или обратитесь в магазин." }, 404);
    const { business, order } = access;
    const admin = getSupabaseAdmin();
    const [deliveryResult, ratingResult] = await Promise.all([
      admin.from("deliveries").select("provider,status,courier_id,courier_name,courier_phone,eta_minutes,updated_at,pickup_lat,pickup_lng,dropoff_lat,dropoff_lng,delivered_at")
        .eq("business_id", business.id).eq("order_id", order.id).maybeSingle(),
      admin.from("order_access_ratings").select("rating").eq("business_id", business.id).eq("order_id", order.id).maybeSingle(),
    ]);
    if (deliveryResult.error || ratingResult.error) throw Error("Tracking query failed");
    const delivery = deliveryResult.data;
    const status = delivery?.status || order.status || "new";
    const complete = Boolean(delivery?.delivered_at) || ["done", "delivered", "cancelled"].includes(status)
      || ["done", "cancelled"].includes(order.status);
    const cancelled = status === "cancelled" || order.status === "cancelled";
    let courier = null;
    if (!complete && delivery?.courier_id) {
      const { data, error } = await admin.from("business_couriers")
        .select("name,phone,last_lat,last_lng,transport_type")
        .eq("id", delivery.courier_id).eq("business_id", business.id).maybeSingle();
      if (error) throw error;
      if (data) courier = { name: data.name, phone: data.phone, lat: data.last_lat, lng: data.last_lng, vehicleType: data.transport_type };
    }
    const step = complete && !cancelled ? 4 : status === "picked_up" ? 3 : delivery?.courier_id ? 2 : 1;
    return accessJson({ ok: true, tracking: {
      code: order.id, orderNumber: order.order_code, provider: delivery?.provider === "yandex" ? "yandex" : "tiyin",
      status, step, statusLabel: cancelled ? "Отменён" : ["", "Заказ принят", "Курьер назначен", "В пути", "Доставлен"][step],
      statusSubtitle: "", isCancelled: cancelled, etaMinutes: complete ? null : delivery?.eta_minutes ?? null,
      updatedAt: delivery?.updated_at || order.created_at,
      yandexTrackingUrl: null, proofPhotoUrl: null, customerRating: ratingResult.data?.rating ?? null,
      store: { name: business.name, city: business.city, slug: business.slug, phone: business.phone, logoUrl: business.logo_url,
        address: "", lat: delivery?.pickup_lat ?? business.delivery_pickup_lat, lng: delivery?.pickup_lng ?? business.delivery_pickup_lng },
      client: { address: "", comment: "", lat: delivery?.dropoff_lat ?? null, lng: delivery?.dropoff_lng ?? null },
      courier,
      order: { total: order.total_price, items: Array.isArray(order.items) ? order.items.map(item => ({
        name: item?.name || "", qty: Number(item?.quantity || 1), price: Number(item?.price || 0),
      })) : [] },
    } });
  } catch {
    return accessJson({ ok: false, error: "Не удалось загрузить доставку" }, 500);
  }
}

export async function POST(req: NextRequest, { params }: Context) {
  if (!sameOrigin(req)) return accessJson({ ok: false }, 403);
  try {
    const access = await authorized(req, (await params).code, "rate");
    if (!access) return accessJson({ ok: false }, 404);
    const admin = getSupabaseAdmin();
    const { data: delivery, error: deliveryError } = await admin.from("deliveries").select("status,delivered_at")
      .eq("business_id", access.business.id).eq("order_id", access.order.id).maybeSingle();
    if (deliveryError) throw deliveryError;
    if (!delivery || (!delivery.delivered_at && delivery.status !== "delivered")) return accessJson({ ok: false }, 404);
    const { rating, comment } = await req.json();
    if (!Number.isInteger(rating) || rating < 1 || rating > 5) return accessJson({ ok: false }, 400);
    const { error } = await admin.from("order_access_ratings").insert({
      business_id: access.business.id, order_id: access.order.id, rating,
      comment: typeof comment === "string" ? comment.trim().slice(0, 500) : "",
    });
    if (error?.code === "23505") return accessJson({ ok: false, error: "Оценка уже сохранена" }, 409);
    if (error) throw error;
    return accessJson({ ok: true, rating });
  } catch {
    return accessJson({ ok: false, error: "Не удалось сохранить оценку" }, 500);
  }
}
