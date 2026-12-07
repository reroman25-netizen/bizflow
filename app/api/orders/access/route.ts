import { NextRequest, NextResponse } from "next/server";
import { accessJson, activeSession, hashAccess, newOrderSession, randomAccess, resolveOrderBusiness, sameOrigin, setOrderSessionCookie, uuid, verifiedOrderBuyer } from "@/lib/orderAccess";
import { getSupabaseAdmin, verifyBusinessOwnerRequest } from "@/lib/supabaseAdmin";

export async function POST(req: NextRequest) {
  if (!sameOrigin(req)) return accessJson({ ok: false }, 403);
  try {
    const form = req.headers.get("content-type")?.startsWith("application/x-www-form-urlencoded");
    const payload = form ? Object.fromEntries(await req.formData()) : await req.json();
    const { action, slug, businessId, orderId, verification, code, linkAccount } = payload;
    if (action === "issue" || action === "revoke") {
      const owner = await verifyBusinessOwnerRequest(req.headers.get("authorization"));
      if (!owner.ok) return accessJson({ ok: false }, 403);
      if (typeof orderId !== "string" || !uuid.test(orderId)) return accessJson({ ok: false }, 404);
      const { admin, business, user } = owner;
      if (action === "revoke") {
        const { error } = await admin.from("order_access_grants").update({ revoked_at: new Date().toISOString(), revoked_by: user.id })
          .eq("business_id", business.id).eq("order_id", orderId).is("revoked_at", null);
        if (error) throw error;
        return accessJson({ ok: true });
      }
      if (!["in_person", "verified_existing_channel"].includes(verification)) return accessJson({ ok: false }, 400);
      const secret = randomAccess();
      const { error } = await admin.from("order_access_grants").insert({
        business_id: business.id, order_id: orderId, issued_by: user.id, verification_method: verification,
        recovery_hash: hashAccess(secret), recovery_expires_at: new Date(Date.now() + 900000).toISOString(),
      });
      if (error?.code === "23503") return accessJson({ ok: false }, 404);
      if (error) throw error;
      return accessJson({ ok: true, code: secret, slug: business.slug });
    }

    const business = await resolveOrderBusiness(slug, businessId);
    if (!business) return accessJson({ ok: false }, 404);
    const response = accessJson({ ok: true });
    const session = await activeSession(req, business.id);
    if (action === "start") {
      if (!session) await newOrderSession(business.id, response);
      return response;
    }
    if (action === "attach") {
      const buyer = await verifiedOrderBuyer(req);
      if (!session || !buyer || typeof orderId !== "string" || !uuid.test(orderId)) {
        return accessJson({ ok: false }, 403);
      }
      const { data, error } = await getSupabaseAdmin().from("order_access_grants")
        .update({ buyer_id: buyer }).eq("business_id", business.id).eq("order_id", orderId)
        .eq("session_hash", session).is("buyer_id", null).is("revoked_at", null)
        .not("issued_by", "is", null).not("consumed_at", "is", null).select("id");
      if (error) throw error;
      return data.length ? accessJson({ ok: true }) : accessJson({ ok: false }, 404);
    }
    if (action !== "redeem" || typeof code !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(code)) {
      return accessJson({ ok: false }, 400);
    }
    const buyer = linkAccount === true ? await verifiedOrderBuyer(req) : null;
    if (linkAccount === true && !buyer) return accessJson({ ok: false }, 403);
    if (form) {
      const token = session ? null : randomAccess();
      const result = await redeem(business.id, code, session ?? hashAccess(token!), buyer, token !== null);
      const target = result
        ? `/track/${encodeURIComponent(result)}?shop=${encodeURIComponent(business.slug)}`
        : `/api/orders/access?shop=${encodeURIComponent(business.slug)}&invalid=1`;
      const redirect = new NextResponse(null, {
        status: 303, headers: { Location: target, "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" },
      });
      if (result && token) setOrderSessionCookie(business.id, token, redirect);
      return redirect;
    }
    if (!session) return accessJson({ ok: false }, 403);
    const result = await redeem(business.id, code, session, buyer);
    return result ? accessJson({ ok: true, orderId: result }) : accessJson({ ok: false }, 404);
  } catch {
    return accessJson({ ok: false, error: "Не удалось выполнить операцию доступа" }, 500);
  }
}

async function redeem(business: string, code: string, session: string, buyer: string | null, newSession = false) {
  const { data, error } = await getSupabaseAdmin().rpc("redeem_order_access", {
    p_business: business, p_recovery: hashAccess(code), p_session: session, p_buyer: buyer, p_new_session: newSession,
  });
  if (error) throw error;
  return data as string | null;
}

export function GET(req: NextRequest) {
  const raw = req.nextUrl.searchParams.get("shop") ?? "";
  const shop = /^[a-zA-Z0-9_-]{1,160}$/.test(raw) ? raw : "";
  return new NextResponse(`<!doctype html><html lang="ru"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>Доступ к заказу</title>
<h1>Доступ к заказу</h1>
<p>Если у вас нет одноразового кода, обратитесь к владельцу магазина.</p>
${req.nextUrl.searchParams.has("invalid") ? "<p>Код недействителен или больше не действует.</p>" : ""}
<form method="post" action="/api/orders/access" autocomplete="off">
<input type="hidden" name="action" value="redeem">
<label>Витрина <input name="slug" value="${shop}" required></label>
<label>Одноразовый код <input type="password" name="code" minlength="43" maxlength="43" required></label>
<button>Открыть заказ</button></form></html>`, {
    headers: {
      "Content-Type": "text/html; charset=UTF-8", "Cache-Control": "no-store", "Referrer-Policy": "no-referrer",
      "Content-Security-Policy": "default-src 'none'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
    },
  });
}
