import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { advanceOwnCourierDeliveryStatus } from "@/lib/courierDispatch";

export async function POST(req: Request) {
  if (process.env.NODE_ENV !== "development" || process.env.TIYIN_DELIVERY_STAND !== "1" ||
      process.env.SUPABASE_INTERNAL_URL !== "http://127.0.0.1:3191") {
    return Response.json({ error: "Недоступно" }, { status: 404 });
  }
  const owner = /^Bearer delivery-stand-owner-([12])$/.exec(req.headers.get("authorization") ?? "")?.[1];
  if (!owner) return Response.json({ error: "Недоступно" }, { status: 401 });
  const businessId = "10000000-0000-4000-8000-00000000000" + owner;
  try {
    const { id, action } = await req.json();
    if (typeof id !== "string" || !/^[a-f0-9-]{36}$/i.test(id) ||
      !["accept","pickup","deliver"].includes(action)) return Response.json({ error: "Неверное действие" }, { status: 400 });
    const admin = getSupabaseAdmin();
    const { data: delivery } = await admin.from("deliveries").select("courier_id")
      .eq("business_id",businessId).eq("id",id).eq("provider","own_courier").maybeSingle();
    if (!delivery?.courier_id) return Response.json({ error: "Курьер не назначен" }, { status: 404 });
    const { data: courier } = await admin.from("business_couriers").select("courier_auth_version")
      .eq("business_id",businessId).eq("id",delivery.courier_id).single();
    if (!courier) return Response.json({ error: "Курьер недоступен" }, { status: 404 });
    const result = await advanceOwnCourierDeliveryStatus({
      deliveryId: id, action, actor: { businessId, courierId: delivery.courier_id, authVersion: courier.courier_auth_version },
    });
    return Response.json({ ok: true, status: result.status });
  } catch {
    return Response.json({ error: "Не удалось изменить статус доставки" }, { status: 409 });
  }
}
