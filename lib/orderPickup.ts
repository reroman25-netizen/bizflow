import { getSupabaseAdmin } from "@/lib/supabaseAdmin";

interface OrderPickup {
  address: string;
  city: string;
  lat: number | null;
  lng: number | null;
  phone: string;
  entrance: string;
  comment: string;
  name: string;
}

export async function orderPickup(businessId: string, orderId: string): Promise<OrderPickup | null> {
  const { data, error } = await getSupabaseAdmin().from("order_delivery_terms")
    .select("pickup").eq("business_id", businessId).eq("order_id", orderId).maybeSingle();
  // Allow the application release and the additive migration to be rolled out separately.
  if (error && !["42P01", "PGRST205"].includes(error.code)) throw new Error("Точка забора заказа недоступна.");
  return data?.pickup?.address ? data.pickup : null;
}
