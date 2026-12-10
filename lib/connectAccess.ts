import { NextRequest } from "next/server";
import { hashAccess, uuid } from "@/lib/orderAccess";
import { getSupabaseAdmin, verifyAdminRequest, verifyBusinessOwnerRequest } from "@/lib/supabaseAdmin";

export class ConnectError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

export type ConnectActor = "customer" | "business" | "operator";
export const connectCookie = (businessId: string) => `__Host-tiyin-connect-${businessId}`;

export async function connectAccess(request: NextRequest, input: { mode?: unknown; businessId?: unknown; slug?: unknown }) {
  const authorization = request.headers.get("authorization");
  if (input.mode === "business") {
    const owner = await verifyBusinessOwnerRequest(authorization);
    if (!owner.ok || owner.business.id !== input.businessId) throw new ConnectError(403, "Нет доступа к бизнесу.");
    return { admin: owner.admin, business: owner.business, actor: "business" as const, subject: "", userId: owner.user.id as string };
  }
  if (input.mode === "operator") {
    const operator = await verifyAdminRequest(authorization);
    if (!operator.ok || typeof input.businessId !== "string" || !uuid.test(input.businessId)) {
      throw new ConnectError(403, "Нет доступа к поддержке.");
    }
    const supportEmail = process.env.ADMIN_EMAIL?.trim().toLowerCase();
    if (!supportEmail || operator.user.email?.toLowerCase() !== supportEmail || !operator.user.email_confirmed_at) {
      throw new ConnectError(403,"Доступен только подтверждённому оператору TIYIN.");
    }
    const { data: business, error } = await operator.admin.from("businesses")
      .select("id,name,slug,city,category").eq("id", input.businessId).maybeSingle();
    if (error) throw error;
    if (!business) throw new ConnectError(404, "Бизнес не найден.");
    return { admin: operator.admin, business, actor: "operator" as const, subject: "", userId: operator.user.id };
  }
  if (input.mode !== "buyer" || typeof input.businessId !== "string" || !uuid.test(input.businessId)) {
    throw new ConnectError(400, "Укажите бизнес.");
  }
  if (typeof input.slug !== "string" || !input.slug || input.slug.length > 160) throw new ConnectError(404,"Витрина не найдена.");
  const admin = getSupabaseAdmin();
  const {data:business,error:businessError}=await admin.from("businesses").select("id,slug,name,city,category")
    .eq("slug",input.slug).eq("id",input.businessId).eq("is_active",true).maybeSingle();
  if (businessError) throw businessError;
  if (!business) throw new ConnectError(404, "Витрина не найдена.");
  if (authorization?.startsWith("Bearer ")) {
    const { data, error } = await admin.auth.getUser(authorization.slice(7));
    if (error || !data.user) throw new ConnectError(401, "Войдите повторно.");
    return { admin, business, actor: "customer" as const, subject: `user:${data.user.id}`, userId: data.user.id };
  }
  const secret = request.cookies.get(connectCookie(business.id))?.value;
  let subject = "";
  if (secret && /^[a-zA-Z0-9_-]{43}$/.test(secret)) {
    const tokenHash = hashAccess(secret);
    const session = await admin.from("connect_guest_sessions").select("token_hash").eq("business_id",business.id)
      .eq("token_hash",tokenHash).gt("expires_at",new Date().toISOString()).maybeSingle();
    if (session.error) throw session.error;
    if (session.data) subject = `guest:${tokenHash}`;
  }
  return { admin, business, actor: "customer" as const, subject, userId: null };
}

export type ConnectAccess = Awaited<ReturnType<typeof connectAccess>>;

export function canReadConnectThread(ctx: Pick<ConnectAccess,"actor"|"subject"|"business">, thread: {
  business_id: string; scope: string; subject: string;
}) {
  if (thread.business_id !== ctx.business.id) return false;
  if (ctx.actor === "operator") return thread.scope === "support";
  if (ctx.actor === "business") return true;
  return thread.scope === "customer" && Boolean(ctx.subject) && thread.subject === ctx.subject;
}

export async function requireConnectThread(ctx: ConnectAccess, id: unknown) {
  if (typeof id !== "string" || !uuid.test(id)) throw new ConnectError(404, "Диалог не найден.");
  const { data, error } = await ctx.admin.from("connect_threads").select("id,business_id,scope,subject")
    .eq("business_id",ctx.business.id).eq("id",id).maybeSingle();
  if (error) throw error;
  if (!data || !canReadConnectThread(ctx,data)) throw new ConnectError(404,"Диалог не найден.");
  return data;
}
