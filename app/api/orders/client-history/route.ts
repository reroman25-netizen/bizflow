import { NextRequest } from "next/server";
import { accessJson, accessOrders, resolveOrderBusiness, sameOrigin } from "@/lib/orderAccess";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";

export async function POST(req: NextRequest) {
  if (!sameOrigin(req)) return accessJson({ ok: false }, 403);
  try {
    const { slug, businessId } = await req.json();
    const business = await resolveOrderBusiness(slug, businessId);
    if (!business) return accessJson({ ok: false }, 404);
    const orders = await accessOrders(req, business.id, "history");
    if (!orders.length) return accessJson({ ok: true, orders });
    const { data, error } = await getSupabaseAdmin().from("deliveries")
      .select("id,order_id,status").eq("business_id", business.id).in("order_id", orders.map(o => o.id));
    if (error) throw error;
    return accessJson({ ok: true, orders: orders.map(({ access_completed_at, ...order }) => ({
      ...order, delivery: data.find(d => d.order_id === order.id) ?? null,
    })) });
  } catch {
    return accessJson({ ok: false, error: "Не удалось загрузить заказы" }, 500);
  }
}
