import { NextRequest } from "next/server";
import {
  accessOrders,
  resolveOrderBusiness,
  sameOrigin,
  uuid,
} from "./orderAccess";
import { getSupabaseAdmin } from "./supabaseAdmin";

// A receipt code is not an access grant. Public invoices have a separate binding.
export async function payableOrder(
  req: NextRequest,
  body: {
    orderId: string;
    orderCode: string;
    businessId?: string;
    slug?: string;
    appId?: string;
    intent?: string;
  },
  provider: "halyk" | "freedom",
) {
  if (
    !sameOrigin(req) ||
    !uuid.test(body.orderId) ||
    typeof body.orderCode !== "string"
  )
    return null;
  const admin = getSupabaseAdmin();
  let business: string;
  const pwa = body.orderCode.startsWith("PWA-");
  if (pwa) {
    const allowed = await (
      await import("./appPayment.server")
    ).verifiedPurchase(
      req,
      body.appId,
      body.intent,
      body.orderId,
      body.orderCode,
      provider,
    );
    if (!allowed) return null;
    business = allowed;
  } else if (body.slug) {
    const store = await resolveOrderBusiness(body.slug, body.businessId);
    if (!store || store.id !== body.businessId) return null;
    const grants = await accessOrders(req, store.id, "history", body.orderId);
    if (!grants.some((o) => o.id === body.orderId)) return null;
    business = store.id;
  } else {
    const { data } = await admin
      .from("business_invoices")
      .select("business_id")
      .eq("order_id", body.orderId)
      .eq("code", body.orderCode)
      .neq("payment_status", "paid")
      .maybeSingle();
    if (!data) return null;
    business = data.business_id;
  }
  const { data } = await admin
    .from("orders")
    .select(
      "id,order_code,business_id,total_price,client_phone,payment_external_id,payment_status,payment_method,source",
    )
    .eq("id", body.orderId)
    .eq("order_code", body.orderCode)
    .eq("business_id", business)
    .eq("payment_provider", provider)
    .in("status", ["new", "in_progress"])
    .in("payment_status", ["unpaid", "failed"])
    .maybeSingle();
  if (
    !data ||
    (body.slug || pwa
      ? data.source === "invoice"
      : data.source !== "invoice") ||
    data.total_price <= 0
  )
    return null;
  if (
    data.payment_method !==
    (provider === "halyk" ? "Halyk ePay" : "Freedom Pay")
  )
    return null;
  return data;
}

// Compare and swap against the exact attempt, including terminal status changes.
export async function claimAttempt(
  order: NonNullable<Awaited<ReturnType<typeof payableOrder>>>,
  previous: string,
  next: string,
) {
  const { data, error } = await getSupabaseAdmin()
    .from("orders")
    .update({ payment_external_id: next })
    .eq("id", order.id)
    .eq("business_id", order.business_id)
    .eq("payment_external_id", previous)
    .eq("payment_method", order.payment_method)
    .eq("total_price", order.total_price)
    .eq("payment_status", order.payment_status)
    .in("status", ["new", "in_progress"])
    .select("id")
    .maybeSingle();
  return !error && !!data;
}
