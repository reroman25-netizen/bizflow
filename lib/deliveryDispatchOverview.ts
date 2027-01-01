import type { getSupabaseAdmin } from "@/lib/supabaseAdmin";

export const dispatchPeriods = ["today", "week", "month"] as const;
export type DispatchPeriod = typeof dispatchPeriods[number];
export type DispatchOverview = {
  total: number;
  previous: number;
  active: number;
  completed: number;
  points: number[];
};

const hour = 3600000;
const day = 24 * hour;
const kazakhstanOffset = 5 * hour;
const pageSize = 500;
const activeStatuses = new Set(["queued", "request_sent", "courier_found", "picked_up"]);

export async function readDispatchOverview(
  admin: ReturnType<typeof getSupabaseAdmin>,
  business: string,
  period: DispatchPeriod,
  now = Date.now(),
): Promise<DispatchOverview> {
  const today = Math.floor((now + kazakhstanOffset) / day) * day - kazakhstanOffset;
  const days = period === "month" ? 30 : period === "week" ? 7 : 1;
  const start = today - (days - 1) * day;
  const previousStart = start - days * day;
  const previousEnd = now - days * day;
  const bucketSize = period === "today" ? hour : day;
  const result: DispatchOverview = {
    total: 0, previous: 0, active: 0, completed: 0,
    points: Array.from({ length: Math.max(1, Math.ceil((now - start) / bucketSize)) }, () => 0),
  };

  // One row per order. Embedded records classify it without counting delivery retries as extra orders.
  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await admin.from("orders")
      .select("created_at,own:deliveries!deliveries_order_id_fkey(status),external:deliveries!deliveries_order_id_fkey()")
      .eq("business_id", business)
      .eq("own.business_id", business)
      .eq("own.provider", "own_courier")
      .eq("external.business_id", business)
      .neq("external.provider", "own_courier")
      .not("external.status", "in", "(cancelled,failed)")
      .is("external", null)
      .or("delivery_method.eq.Доставка курьером,own.not.is.null")
      .gte("created_at", new Date(previousStart).toISOString())
      .lt("created_at", new Date(now).toISOString())
      .order("created_at").order("id")
      .range(offset, offset + pageSize - 1);
    if (error) throw error;
    for (const order of data) {
      const created = Date.parse(order.created_at);
      if (created < previousEnd) result.previous++;
      if (created < start) continue;
      result.total++;
      result.points[Math.floor((created - start) / bucketSize)]++;
      if (order.own.some(d => d.status === "delivered")) result.completed++;
      else if (order.own.some(d => activeStatuses.has(d.status))) result.active++;
    }
    if (data.length < pageSize) return result;
  }
}
