import { notFound } from "next/navigation";
import Dispatcher from "@/app/delivery/Dispatcher";
import type { DispatcherPreviewData } from "@/app/delivery/Dispatcher";

export default function DeliveryPreview() {
  if (process.env.NODE_ENV !== "development") notFound();
  const now = new Date().toISOString();
  const preview: DispatcherPreviewData = {
    couriers: [{
      id: "demo-courier", name: "Курьер Tamyr", phone: "+7 000 000 00 01", transport_type: "car",
      work_zone: "Алматы", work_schedule: "10:00 – 19:00", payout_per_delivery: 900, max_concurrent_orders: 3,
      courier_invite_expires_at: null, courier_confirmation_pending: false, courier_verified_at: now,
      is_active: true, is_online: true, last_lat: null, last_lng: null, completed_count: 1, total_earned: 900, created_at: now,
    }],
    pendingOrders: [{
      id: "demo-order", order_code: "DEMO-1048", client_name: "Клиент 1", client_phone: "+7 000 000 00 00",
      delivery_address: "Алматы, пр. Абая", comment: "", total_price: 18500, payment_method: "kaspi",
      payment_status: "paid", status: "new", items: [{ name: "Ваза «Дала»", quantity: 1, price: 18500 }], created_at: now,
    }],
    deliveries: [{
      id: "demo-delivery", order_id: "demo-completed", status: "delivered", courier_id: "demo-courier",
      courier_name: "Курьер Tamyr", courier_phone: "+7 000 000 00 01", courier_payout: 900,
      pickup_address: "Алматы, пр. Абая, 44", dropoff_address: "Алматы", dropoff_lat: null, dropoff_lng: null,
      distance_km: null, eta_minutes: null, delivered_at: now, created_at: now,
    }],
  };
  return <Dispatcher preview={preview} />;
}
