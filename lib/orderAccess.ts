import { consumerOrigin } from "./consumerHost";
import { createHash, randomBytes } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { getSupabaseAdmin } from "./supabaseAdmin";

export const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
export const hashAccess = (value: string) => createHash("sha256").update(value).digest("hex");
export const randomAccess = () => randomBytes(32).toString("base64url");
export const sessionLifetime = 90 * 86400;

export function accessJson(data: unknown, status = 200) {
  return NextResponse.json(data, {
    status, headers: { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" },
  });
}

export function sameOrigin(req: NextRequest) {
  const origin = req.headers.get("origin");
  const configured = consumerOrigin(req) ?? process.env.NEXT_PUBLIC_SITE_URL;
  const host = req.headers.get("host");
  const expected = configured ? new URL(configured).origin
    : host ? `${req.nextUrl.protocol}//${host}` : req.nextUrl.origin;
  return origin !== null && origin === expected;
}

function cookieName(business: string) {
  return `__Host-tiyin-orders-${business}`;
}

export function sessionHash(req: NextRequest, id: string) {
  const token = req.cookies.get(cookieName(id))?.value;
  return token && /^[A-Za-z0-9_-]{43}$/.test(token) ? hashAccess(token) : null;
}

export async function activeSession(req: NextRequest, business: string) {
  const hash = sessionHash(req, business);
  if (!hash) return null;
  const { data, error } = await getSupabaseAdmin().from("order_guest_sessions")
    .select("token_hash").eq("business_id", business).eq("token_hash", hash)
    .gt("expires_at", new Date().toISOString()).maybeSingle();
  if (error) throw error;
  return data ? hash : null;
}

export async function newOrderSession(business: string, response: NextResponse) {
  const token = randomAccess();
  const hash = hashAccess(token);
  const { error } = await getSupabaseAdmin().from("order_guest_sessions").insert({
    business_id: business, token_hash: hash, expires_at: new Date(Date.now() + sessionLifetime * 1000).toISOString(),
  });
  if (error) throw error;
  setOrderSessionCookie(business, token, response);
  return hash;
}

export function setOrderSessionCookie(business: string, token: string, response: NextResponse) {
  response.cookies.set(cookieName(business), token, {
    secure: true, httpOnly: true, sameSite: "lax", path: "/", maxAge: sessionLifetime,
  });
}

export async function resolveOrderBusiness(slug: unknown, requested?: unknown) {
  if (typeof slug !== "string" || !slug || slug.length > 160) return null;
  const { data, error } = await getSupabaseAdmin().from("businesses")
    .select("id,slug,name,city,logo_url,phone,delivery_pickup_lat,delivery_pickup_lng")
    .eq("slug", slug).maybeSingle();
  if (error) throw error;
  return data && (requested === undefined || requested === data.id) ? data : null;
}

export async function verifiedOrderBuyer(req: NextRequest) {
  const auth = req.headers.get("authorization");
  if (!auth?.startsWith("Bearer ")) return null;
  const { data, error } = await getSupabaseAdmin().auth.getUser(auth.slice(7));
  return error || data.user?.is_anonymous ? null : data.user?.id ?? null;
}

type Action = "history" | "track" | "rate";
const orderColumns = "id,order_code,status,payment_method,payment_status,delivery_method,total_price,items,created_at,access_completed_at";

export async function accessOrders(req: NextRequest, business: string, action: Action, orderId?: string) {
  if (action !== "history" && (!orderId || !uuid.test(orderId))) return [];
  const admin = getSupabaseAdmin();
  const [session, buyer] = await Promise.all([activeSession(req, business), verifiedOrderBuyer(req)]);
  const readGrants = async (column: "session_hash" | "buyer_id", value: string | null) => {
    if (!value) return [];
    let query = admin.from("order_access_grants").select("order_id").eq("business_id", business)
      .eq(column, value).contains("actions", [action]).is("revoked_at", null).order("issued_at", { ascending: false }).limit(100);
    if (orderId) query = query.eq("order_id", orderId);
    const { data, error } = await query;
    if (error) throw error;
    return data.map(row => row.order_id as string);
  };
  const [guestOrders, buyerOrders] = await Promise.all([readGrants("session_hash", session), readGrants("buyer_id", buyer)]);
  let ownerOrder: string | undefined;
  if (action === "track" && buyer && orderId) {
    const { data, error } = await admin.from("businesses").select("id")
      .eq("id", business).eq("owner_id", buyer).maybeSingle();
    if (error) throw error;
    if (data) ownerOrder = orderId;
  }
  const ids = Array.from(new Set([...guestOrders, ...buyerOrders, ...(ownerOrder ? [ownerOrder] : [])]));
  if (!ids.length) return [];
  const { data, error } = await admin.from("orders").select(orderColumns)
    .eq("business_id", business).in("id", ids).order("created_at", { ascending: false });
  if (error) throw error;
  const now = Date.now();
  return data.filter(order => {
    if (action === "rate" && order.status !== "done") return false;
    if (order.id === ownerOrder || buyerOrders.includes(order.id)) return true;
    const completed = order.access_completed_at ??
      (["done", "cancelled"].includes(order.status) ? order.created_at : null);
    return !completed || Date.parse(completed) + 30 * 86400000 > now;
  }).slice(0, 30);
}
