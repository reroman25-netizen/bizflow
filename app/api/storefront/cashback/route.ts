import { accessJson, verifiedOrderBuyer } from "@/lib/orderAccess";
import { NextRequest, NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import {
  findOrMergeClientByPhone,
  getEffectiveBonusBalance, ownsBonusAccount,
} from "@/lib/cashback";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const slug = String(req.nextUrl.searchParams.get("slug") || "").trim();
    const businessIdParam = String(req.nextUrl.searchParams.get("businessId") || "").trim();
    const rawPhone = String(req.nextUrl.searchParams.get("phone") || "").trim();

    if (!slug && !businessIdParam) {
      return NextResponse.json({ error: "Укажите магазин" }, { status: 400 });
    }

    const admin = getSupabaseAdmin();
    let bizQuery = admin
      .from("businesses")
      .select(
        "id, name, cashback_enabled, cashback_percent, cashback_max_redeem_percent, cashback_welcome_bonus, cashback_expire_days"
      );

    if (businessIdParam) {
      bizQuery = bizQuery.eq("id", businessIdParam);
    } else {
      bizQuery = bizQuery.eq("slug", slug);
    }

    const { data: biz } = await bizQuery.maybeSingle();
    if (!biz) {
      return NextResponse.json({ error: "Магазин не найден" }, { status: 404 });
    }

    const enabled = Boolean(biz.cashback_enabled);
    const percent = Number(biz.cashback_percent ?? 5);
    const maxRedeemPercent = Number(biz.cashback_max_redeem_percent ?? 50);
    const welcomeBonus = Number(biz.cashback_welcome_bonus ?? 0);
    const expireDays =
      biz.cashback_expire_days && Number(biz.cashback_expire_days) > 0
        ? Number(biz.cashback_expire_days)
        : null;

    const buyer = rawPhone ? await verifiedOrderBuyer(req) : null;
    if (!buyer) {
      return NextResponse.json({
        ok: true,
        enabled,
        percent,
        maxRedeemPercent,
        welcomeBonus,
        clientFound: false,
        bonusBalance: 0,
        transactions: [],
      });
    }

    const client = await findOrMergeClientByPhone({
      businessId: biz.id,
      rawPhone,
      createIfMissing: false, readOnly:true,
    });

    if (!client || !await ownsBonusAccount(biz.id,client.id,buyer)) {
      return NextResponse.json({
        ok: true,
        enabled,
        percent,
        maxRedeemPercent,
        welcomeBonus,
        clientFound: false,
        bonusBalance: 0,
        transactions: [],
      });
    }

    const bonusBalance = getEffectiveBonusBalance({
      bonusBalance: client.bonus_balance,
      bonusExpiresAt: client.bonus_expires_at,
      expireDays,
    });

    const { data: txRows } = await admin
      .from("cashback_transactions")
      .select("id, type, amount, balance_after, order_code, note, created_at")
      .eq("business_id", biz.id)
      .eq("client_id", client.id)
      .order("created_at", { ascending: false })
      .limit(20);

    return accessJson({
      ok: true,
      enabled,
      percent,
      maxRedeemPercent,
      welcomeBonus,
      clientFound: true,
      clientName: client.name || "",
      bonusBalance,
      transactions: Array.isArray(txRows) ? txRows : [],
    });
  } catch {
    return NextResponse.json(
      { error: "Ошибка проверки бонусов" },
      { status: 500 }
    );
  }
}
