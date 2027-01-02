import { NextRequest, NextResponse } from "next/server";
import { verifyBusinessOwnerRequest } from "@/lib/supabaseAdmin";
import { uuid } from "@/lib/orderAccess";

const reply = (body: unknown, status = 200) => NextResponse.json(body, {
  status, headers: { "Cache-Control": "private, no-store" },
});

export async function POST(req: NextRequest) {
  const identity = await verifyBusinessOwnerRequest(req.headers.get("authorization"));
  if (!identity.ok) return reply({ error: "Требуется авторизация" }, 401);
  const { business, user, admin } = identity;
  if (req.headers.get("x-tiyin-business") !== business.id || business.is_active === false) {
    return reply({ error: "Недоступный бизнес" }, 403);
  }

  try {
    const data = await req.json();
    if (data.action === "feed") {
      if (!Array.isArray(data.orders) || data.orders.length > 1000 ||
        data.orders.some((id: unknown) => typeof id !== "string" || !uuid.test(id))) {
        return reply({ error: "Неверный список заказов" }, 400);
      }
      const result = await admin.rpc("tiyin_inbox_feed", {
        p_actor: user.id, p_business: business.id, p_orders: data.orders,
      });
      if (result.error) throw result.error;
      return reply(process.env.TIYIN_TELEGRAM_V2 === "1" ? { ...result.data, telegramMilestones: true } : result.data);
    }
    if (data.action === "telegramMilestone" && process.env.TIYIN_TELEGRAM_V2 === "1") {
      if (typeof data.orderId !== "string" || !uuid.test(data.orderId) || !["preparing","ready"].includes(data.event)) {
        return reply({ error: "Укажите заказ и этап подготовки" }, 400);
      }
      const result = await admin.rpc("telegram_shop_order_milestone", {
        p_actor:user.id,p_business:business.id,p_order:data.orderId,p_event:data.event,
      });
      if (result.error) throw result.error;
      return result.data === true ? reply({ ok:true }) : reply({ error:"Этап недоступен для этого заказа" }, 409);
    }
    if (typeof data.key !== "string" || !/^(?:order|payment|paid_invoice|receipt|delivery|delivered):[a-f0-9-]{1,36}(?::[0-9]{1,13})?$/.test(data.key)
      || !["read", "archive", "restore"].includes(data.action)) {
      return reply({ error: "Неизвестное действие" }, 400);
    }
    if (typeof data.orderId !== "string" || !uuid.test(data.orderId))
      return reply({ error: "Неизвестный заказ" }, 400);
    if (data.key.startsWith("order:")) {
      if (data.key !== "order:" + data.orderId) return reply({ error: "Неизвестный заказ" }, 400);
      const order = await admin.from("orders").select("id").eq("business_id", business.id).eq("id", data.orderId).maybeSingle();
      if (order.error) throw order.error;
      if (!order.data) return reply({ error: "Заказ недоступен" }, 404);
    } else {
      if (data.action !== "read") return reply({ error: "Неизвестное действие" }, 400);
      const feed = await admin.rpc("tiyin_inbox_feed", { p_actor: user.id, p_business: business.id, p_orders: [data.orderId] });
      if (feed.error) throw feed.error;
      if (!feed.data?.events?.some((event: { key: string }) => event.key === data.key))
        return reply({ error: "Событие недоступно" }, 404);
    }
    const result = await admin.from("tiyin_inbox_marks").upsert({
      business_id: business.id, actor_id: user.id, entry_key: data.key,
      ...(data.action === "read" ? { read_at: new Date().toISOString() } : { archived: data.action === "archive" }),
    }, { onConflict: "business_id,actor_id,entry_key", defaultToNull: false });
    if (result.error) throw result.error;
    return reply({ ok: true });
  } catch {
    return reply({ error: "Входящие временно недоступны" }, 503);
  }
}
