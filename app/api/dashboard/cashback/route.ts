import { NextRequest, NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import {
  adjustClientBonusManually,
  awardCashbackForPaidOrder,
  refundBonusForCancelledOrder,
} from "@/lib/cashback";

export const dynamic = "force-dynamic";

async function getOwnedBusiness(req: NextRequest) {
  const authHeader = req.headers.get("authorization") || "";
  const token = authHeader.replace(/^Bearer\s+/i, "").trim();
  if (!token) return null;

  const admin = getSupabaseAdmin();
  const { data: userRes, error: userErr } = await admin.auth.getUser(token);
  if (userErr || !userRes.user) return null;

  const { data: biz } = await admin
    .from("businesses")
    .select("*")
    .eq("owner_id", userRes.user.id)
    .maybeSingle();

  if (!biz) return null;
  return { admin, business: biz };
}

export async function GET(req: NextRequest) {
  try {
    const owned = await getOwnedBusiness(req);
    if (!owned) {
      return NextResponse.json({ error: "Требуется авторизация" }, { status: 401 });
    }

    const { admin, business } = owned;
    const clientId = String(req.nextUrl.searchParams.get("clientId") || "").trim();

    let transactions: unknown[] = [];
    if (clientId) {
      const { data: txData } = await admin
        .from("cashback_transactions")
        .select("*")
        .eq("business_id", business.id)
        .eq("client_id", clientId)
        .order("created_at", { ascending: false })
        .limit(50);
      transactions = Array.isArray(txData) ? txData : [];
    }

    return NextResponse.json({
      ok: true,
      settings: {
        cashback_enabled: Boolean(business.cashback_enabled),
        cashback_percent: Number(business.cashback_percent ?? 5),
        cashback_max_redeem_percent: Number(business.cashback_max_redeem_percent ?? 50),
        cashback_welcome_bonus: Number(business.cashback_welcome_bonus ?? 0),
        cashback_expire_days: business.cashback_expire_days ?? null,
      },
      transactions,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Ошибка загрузки кэшбэка" },
      { status: 500 }
    );
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const owned = await getOwnedBusiness(req);
    if (!owned) {
      return NextResponse.json({ error: "Требуется авторизация" }, { status: 401 });
    }

    const body = await req.json();
    const enabled = Boolean(body?.cashback_enabled);
    const percent = Math.min(50, Math.max(1, Number(body?.cashback_percent ?? 5)));
    const maxRedeemPercent = Math.min(
      100,
      Math.max(5, Math.round(Number(body?.cashback_max_redeem_percent ?? 50)))
    );
    const welcomeBonus = Math.min(
      100000,
      Math.max(0, Math.round(Number(body?.cashback_welcome_bonus ?? 0)))
    );
    const rawExpire = body?.cashback_expire_days;
    const expireDays =
      rawExpire === null || rawExpire === "" || Number(rawExpire) <= 0
        ? null
        : Math.round(Number(rawExpire));

    const { admin, business } = owned;
    const { error } = await admin
      .from("businesses")
      .update({
        cashback_enabled: enabled,
        cashback_percent: percent,
        cashback_max_redeem_percent: maxRedeemPercent,
        cashback_welcome_bonus: welcomeBonus,
        cashback_expire_days: expireDays,
      })
      .eq("id", business.id);

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    return NextResponse.json({
      ok: true,
      settings: {
        cashback_enabled: enabled,
        cashback_percent: percent,
        cashback_max_redeem_percent: maxRedeemPercent,
        cashback_welcome_bonus: welcomeBonus,
        cashback_expire_days: expireDays,
      },
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Ошибка сохранения настроек" },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const owned = await getOwnedBusiness(req);
    if (!owned) {
      return NextResponse.json({ error: "Требуется авторизация" }, { status: 401 });
    }

    const body = await req.json();
    const action = String(body?.action || "adjust_client").trim();
    const { admin, business } = owned;

    if (action === "award_order") {
      const orderId = String(body?.orderId || "").trim();
      const res = await awardCashbackForPaidOrder(orderId, business.id);
      return NextResponse.json({ ok: true, ...res });
    }

    if (action === "refund_order") {
      const orderId = String(body?.orderId || "").trim();
      const refunded = await refundBonusForCancelledOrder(orderId, business.id);
      return NextResponse.json({ ok: true, refunded });
    }

    const clientId = String(body?.clientId || "").trim();
    const mode = body?.mode === "deduct" ? "deduct" : "add";
    const amount = Math.round(Number(body?.amount || 0));
    const note = String(body?.note || "").trim();

    const requestId = String(body?.requestId || "");
    if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(requestId)) {
      return NextResponse.json({ error: "Требуется ключ операции" }, { status: 400 });
    }
    const adjRes = await adjustClientBonusManually({
      businessId: business.id,
      clientId,
      requestId,
      mode,
      amount,
      note,
    });

    if (!adjRes.ok) {
      return NextResponse.json(
        { error: adjRes.error || "Не удалось изменить бонусы" },
        { status: 400 }
      );
    }

    const { data: txData } = await admin
      .from("cashback_transactions")
      .select("*")
      .eq("business_id", business.id)
      .eq("client_id", clientId)
      .order("created_at", { ascending: false })
      .limit(50);

    return NextResponse.json({
      ok: true,
      balanceAfter: adjRes.balanceAfter ?? 0,
      transactions: Array.isArray(txData) ? txData : [],
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Ошибка операции с бонусами" },
      { status: 500 }
    );
  }
}
