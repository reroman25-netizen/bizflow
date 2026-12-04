import { NextRequest, NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";

export const dynamic = "force-dynamic";

type AnyRecord = Record<string, unknown>;

function toNumber(v: unknown): number | null {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string" && v.trim() !== "") {
    const n = Number(v);
    if (Number.isFinite(n)) return n;
  }
  return null;
}

function toStringSafe(v: unknown, fallback = ""): string {
  return typeof v === "string" ? v.trim() : v != null ? String(v).trim() : fallback;
}

function calcDistanceKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function resolveStep(rawStatus: string): {
  step: 1 | 2 | 3 | 4;
  label: string;
  subtitle: string;
  isCancelled: boolean;
} {
  const s = rawStatus.toLowerCase();
  if (["cancelled", "canceled", "failed", "returned"].includes(s)) {
    return {
      step: 1,
      label: "Доставка отменена",
      subtitle: "Свяжитесь с магазином для уточнения деталей",
      isCancelled: true,
    };
  }
  if (["delivered", "completed", "done", "finished"].includes(s)) {
    return {
      step: 4,
      label: "Заказ доставлен",
      subtitle: "Спасибо за покупку! Будем рады вашей оценке",
      isCancelled: false,
    };
  }
  if (
    [
      "picked_up",
      "in_transit",
      "on_the_way",
      "delivering",
      "arrived",
      "pickuped",
      "delivery_arrived",
    ].includes(s)
  ) {
    return {
      step: 3,
      label: s === "arrived" || s === "delivery_arrived" ? "Курьер уже у вас" : "Курьер уже в пути",
      subtitle:
        s === "arrived" || s === "delivery_arrived"
          ? "Курьер на месте — можно встречать заказ"
          : "Курьер забрал заказ из магазина и едет к вам",
      isCancelled: false,
    };
  }
  if (
    [
      "assigned",
      "accepted",
      "courier_assigned",
      "courier_found",
      "performer_found",
      "pickup_arrived",
    ].includes(s)
  ) {
    return {
      step: 2,
      label: "Назначен курьер",
      subtitle: "Курьер направляется в магазин за вашим заказом",
      isCancelled: false,
    };
  }
  return {
    step: 1,
    label: "Заказ принят",
    subtitle: "Магазин готовит заказ и подбирает курьера",
    isCancelled: false,
  };
}

function isUuid(str: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(str);
}

function pickBestDelivery(rows: AnyRecord[] | null | undefined): AnyRecord | null {
  if (!Array.isArray(rows) || rows.length === 0) return null;
  const sorted = [...rows].sort((a, b) => {
    const ta = new Date(String(a.updated_at || a.created_at || 0)).getTime();
    const tb = new Date(String(b.updated_at || b.created_at || 0)).getTime();
    return tb - ta;
  });
  const active = sorted.find(
    (r) => !["cancelled", "failed"].includes(String(r.status || "").toLowerCase())
  );
  return active || sorted[0];
}

async function geocodeAddressFallback(
  address: string,
  city: string
): Promise<{ lat: number; lng: number } | null> {
  const cleanAddr = address.trim();
  if (!cleanAddr || cleanAddr === "Адрес уточняется") return null;
  try {
    const q = `${cleanAddr}, ${city || "Алматы"}, Казахстан`;
    const url = `https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(
      q
    )}`;
    const res = await fetch(url, {
      headers: { "User-Agent": "TIYIN-Delivery-Tracker/1.0" },
      signal: AbortSignal.timeout(2500),
      cache: "force-cache",
    });
    if (!res.ok) return null;
    const arr = (await res.json()) as Array<{ lat?: string; lon?: string }>;
    if (Array.isArray(arr) && arr[0]?.lat && arr[0]?.lon) {
      const lat = Number(arr[0].lat);
      const lng = Number(arr[0].lon);
      if (Number.isFinite(lat) && Number.isFinite(lng)) {
        return { lat, lng };
      }
    }
  } catch {
    // ignore
  }
  return null;
}

async function findDeliveryAndOrder(code: string) {
  const admin = getSupabaseAdmin();
  let delivery: AnyRecord | null = null;
  let order: AnyRecord | null = null;

  if (isUuid(code)) {
    const [byId, byOrderId] = await Promise.all([
      admin.from("order_deliveries").select("*").eq("id", code).limit(5),
      admin.from("order_deliveries").select("*").eq("order_id", code).limit(5),
    ]);
    delivery =
      pickBestDelivery(byId.data as AnyRecord[]) ||
      pickBestDelivery(byOrderId.data as AnyRecord[]);
  }

  if (!delivery) {
    const byUrl = await admin
      .from("order_deliveries")
      .select("*")
      .ilike("tracking_url", `%${code}%`)
      .limit(5);
    delivery = pickBestDelivery(byUrl.data as AnyRecord[]);
  }

  if (delivery?.order_id) {
    const { data } = await admin
      .from("orders")
      .select("*")
      .eq("id", String(delivery.order_id))
      .maybeSingle();
    if (data) order = data as AnyRecord;
  }

  if (!order) {
    if (isUuid(code)) {
      const { data } = await admin
        .from("orders")
        .select("*")
        .eq("id", code)
        .maybeSingle();
      if (data) order = data as AnyRecord;
    }
    if (!order) {
      const { data } = await admin
        .from("orders")
        .select("*")
        .ilike("order_code", code)
        .limit(3);
      if (Array.isArray(data) && data.length > 0) {
        order = data[0] as AnyRecord;
      }
    }
  }

  if (order && !delivery) {
    if (order.id) {
      const byOrdId = await admin
        .from("order_deliveries")
        .select("*")
        .eq("order_id", String(order.id))
        .limit(5);
      delivery = pickBestDelivery(byOrdId.data as AnyRecord[]);
    }
    if (!delivery && order.order_code) {
      const byOrdCodeUrl = await admin
        .from("order_deliveries")
        .select("*")
        .ilike("tracking_url", `%${String(order.order_code)}%`)
        .limit(5);
      delivery = pickBestDelivery(byOrdCodeUrl.data as AnyRecord[]);
    }
  }

  return { delivery, order };
}

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ code: string }> }
) {
  try {
    const { code: rawCode } = await context.params;
    const code = decodeURIComponent(rawCode || "").trim();

    if (!code) {
      return NextResponse.json({ ok: false, error: "Код отслеживания не указан" }, { status: 400 });
    }

    const admin = getSupabaseAdmin();
    const { delivery, order } = await findDeliveryAndOrder(code);

    if (!delivery && !order) {
      return NextResponse.json({ ok: false, error: "Заказ не найден" }, { status: 404 });
    }

    const businessId = toStringSafe(delivery?.business_id || order?.business_id);
    const courierId = toStringSafe(delivery?.courier_id || order?.courier_id);

    const [bizRes, courierRes] = await Promise.all([
      businessId
        ? admin.from("businesses").select("*").eq("id", businessId).maybeSingle()
        : Promise.resolve({ data: null }),
      courierId
        ? admin
            .from("business_couriers")
            .select("id, name, phone, transport_type, last_lat, last_lng")
            .eq("id", courierId)
            .maybeSingle()
        : Promise.resolve({ data: null }),
    ]);

    const biz = (bizRes.data || {}) as AnyRecord;
    const courierRow = (courierRes.data || null) as AnyRecord | null;

    const rawStatus = toStringSafe(
      delivery?.status ||
        order?.delivery_status ||
        (order?.status === "done" ? "delivered" : "pending"),
      "pending"
    );
    const statusInfo = resolveStep(rawStatus);

    const providerRaw = toStringSafe(
      delivery?.provider || delivery?.delivery_provider || order?.delivery_provider
    ).toLowerCase();
    const yandexTrackingUrl = toStringSafe(
      delivery?.yandex_tracking_url ||
        (String(delivery?.tracking_url || "").includes("yandex") ? delivery?.tracking_url : "") ||
        order?.yandex_tracking_url
    );
    const provider: "tiyin" | "yandex" =
      providerRaw.includes("yandex") || yandexTrackingUrl.includes("yandex")
        ? "yandex"
        : "tiyin";

    const storeCity = toStringSafe(biz.city, "Алматы");
    const storeLat =
      toNumber(
        delivery?.pickup_lat ??
          delivery?.store_lat ??
          biz.delivery_pickup_lat ??
          biz.lat ??
          biz.store_lat
      ) ?? 43.238949;
    const storeLng =
      toNumber(
        delivery?.pickup_lng ??
          delivery?.store_lng ??
          biz.delivery_pickup_lng ??
          biz.lng ??
          biz.store_lng
      ) ?? 76.889709;

    const clientAddress = toStringSafe(
      delivery?.dropoff_address || order?.delivery_address || order?.address,
      "Адрес уточняется"
    );

    let clientLat = toNumber(
      delivery?.dropoff_lat ?? delivery?.client_lat ?? order?.delivery_lat ?? order?.lat
    );
    let clientLng = toNumber(
      delivery?.dropoff_lng ?? delivery?.client_lng ?? order?.delivery_lng ?? order?.lng
    );

    if ((clientLat == null || clientLng == null) && clientAddress !== "Адрес уточняется") {
      const geo = await geocodeAddressFallback(clientAddress, storeCity);
      if (geo) {
        clientLat = geo.lat;
        clientLng = geo.lng;
      }
    }

    let courierLat = toNumber(
      delivery?.courier_lat ?? courierRow?.current_lat ?? courierRow?.last_lat
    );
    let courierLng = toNumber(
      delivery?.courier_lng ?? courierRow?.current_lng ?? courierRow?.last_lng
    );
    let courierIsEstimated = false;

    const resolvedCourierName = toStringSafe(courierRow?.name || delivery?.courier_name);
    const resolvedCourierPhone = toStringSafe(courierRow?.phone || delivery?.courier_phone);
    const resolvedVehicleType = toStringSafe(
      courierRow?.transport_type || courierRow?.vehicle_type,
      "car"
    );

    if ((courierLat == null || courierLng == null) && resolvedCourierName && statusInfo.step >= 2 && statusInfo.step < 4) {
      courierIsEstimated = true;
      if (statusInfo.step === 3 && clientLat != null && clientLng != null) {
        courierLat = Number(((storeLat + clientLat) / 2).toFixed(6));
        courierLng = Number(((storeLng + clientLng) / 2).toFixed(6));
      } else {
        courierLat = storeLat;
        courierLng = storeLng;
      }
    }

    let etaMinutes: number | null = toNumber(delivery?.eta_minutes);
    if (statusInfo.step < 4 && !statusInfo.isCancelled) {
      if (courierLat && courierLng && clientLat && clientLng && !courierIsEstimated) {
        const km = calcDistanceKm(courierLat, courierLng, clientLat, clientLng);
        etaMinutes = Math.max(3, Math.round((km / 24) * 60) + (statusInfo.step < 3 ? 8 : 2));
      } else if (!etaMinutes && clientLat && clientLng) {
        const km = calcDistanceKm(storeLat, storeLng, clientLat, clientLng);
        const baseEta = Math.max(10, Math.round((km / 22) * 60) + 6);
        etaMinutes = statusInfo.step === 3 ? Math.max(6, Math.round(baseEta * 0.6)) : baseEta;
      } else if (!etaMinutes) {
        etaMinutes = statusInfo.step === 3 ? 15 : statusInfo.step === 2 ? 25 : 35;
      }
    } else {
      etaMinutes = null;
    }

    const rawItems = Array.isArray(order?.items)
      ? order.items
      : Array.isArray(order?.order_items)
      ? order.order_items
      : [];

    const items = rawItems.map((it: unknown) => {
      const obj = (it || {}) as AnyRecord;
      return {
        name: toStringSafe(obj.name || obj.title || obj.product_name, "Товар"),
        qty: toNumber(obj.quantity ?? obj.qty) ?? 1,
        price: toNumber(obj.price ?? obj.unit_price) ?? 0,
      };
    });

    const orderNumber = toStringSafe(
      order?.order_code || order?.order_number || delivery?.order_code || order?.id?.toString().slice(0, 8),
      code.slice(0, 8)
    );

    return NextResponse.json({
      ok: true,
      tracking: {
        code,
        orderNumber,
        provider,
        status: rawStatus,
        step: statusInfo.step,
        statusLabel: statusInfo.label,
        statusSubtitle: statusInfo.subtitle,
        isCancelled: statusInfo.isCancelled,
        etaMinutes,
        updatedAt: toStringSafe(delivery?.updated_at || order?.updated_at || new Date().toISOString()),
        yandexTrackingUrl: yandexTrackingUrl || null,
        proofPhotoUrl: toStringSafe(delivery?.proof_photo_url || delivery?.photo_url) || null,
        customerRating: toNumber(delivery?.customer_rating ?? order?.customer_rating),
        store: {
          name: toStringSafe(biz.name, "TIYIN Магазин"),
          city: storeCity,
          slug: toStringSafe(biz.slug),
          phone: toStringSafe(biz.phone || biz.whatsapp),
          logoUrl: toStringSafe(biz.logo_url || biz.avatar_url) || null,
          address: toStringSafe(delivery?.pickup_address || biz.delivery_pickup_address || biz.address),
          lat: storeLat,
          lng: storeLng,
        },
        client: {
          address: clientAddress,
          comment: toStringSafe(delivery?.comment || order?.comment),
          lat: clientLat,
          lng: clientLng,
        },
        courier: resolvedCourierName
          ? {
              name: resolvedCourierName,
              phone: resolvedCourierPhone,
              vehicleType: resolvedVehicleType,
              lat: courierLat,
              lng: courierLng,
              isEstimated: courierIsEstimated,
            }
          : null,
        order: {
          total: toNumber(order?.total_price ?? order?.total_amount ?? order?.total ?? order?.amount) ?? 0,
          items,
        },
      },
    });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Ошибка загрузки трекинга" },
      { status: 500 }
    );
  }
}

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ code: string }> }
) {
  try {
    const { code: rawCode } = await context.params;
    const code = decodeURIComponent(rawCode || "").trim();
    const body = (await req.json()) as { rating?: number; comment?: string };
    const rating = Number(body.rating);

    if (!code || !Number.isInteger(rating) || rating < 1 || rating > 5) {
      return NextResponse.json({ ok: false, error: "Оценка должна быть от 1 до 5" }, { status: 400 });
    }

    const comment = typeof body.comment === "string" ? body.comment.trim().slice(0, 500) : "";
    const admin = getSupabaseAdmin();
    const { delivery, order } = await findDeliveryAndOrder(code);

    if (!delivery && !order) {
      return NextResponse.json({ ok: false, error: "Заказ не найден" }, { status: 404 });
    }

    if (delivery?.id) {
      await admin
        .from("order_deliveries")
        .update({ customer_rating: rating, customer_review: comment || null })
        .eq("id", String(delivery.id));
    } else if (order?.id) {
      await admin
        .from("orders")
        .update({ customer_rating: rating, customer_review: comment || null })
        .eq("id", String(order.id));
    }

    return NextResponse.json({ ok: true, rating });
  } catch {
    return NextResponse.json({ ok: true });
  }
}
