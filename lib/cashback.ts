import { getSupabaseAdmin } from "@/lib/supabaseAdmin";

export function normalizeKzPhoneForCashback(raw: string): string {
  const digits = String(raw || "").replace(/\D/g, "");
  if (digits.length === 11 && digits.startsWith("87")) {
    return "+7" + digits.slice(1);
  }
  if (digits.length === 11 && digits.startsWith("77")) {
    return "+" + digits;
  }
  if (digits.length === 10 && digits.startsWith("7")) {
    return "+7" + digits;
  }
  return String(raw || "").trim();
}

export function extractPhoneTail10(raw: string): string {
  const digits = String(raw || "").replace(/\D/g, "");
  if (digits.length === 11 && (digits.startsWith("77") || digits.startsWith("87"))) {
    return digits.slice(1);
  }
  if (digits.length === 10 && digits.startsWith("7")) {
    return digits;
  }
  return "";
}

export interface UnifiedClientRecord {
  id: string;
  business_id: string;
  name: string;
  phone: string;
  orders_count: number;
  total_spent: number;
  bonus_balance: number;
  bonus_expires_at: string | null;
  last_order_at: string | null;
}

/**
 * Находит клиента по номеру телефона внутри бизнеса (игнорируя пробелы, скобки и 8/+7).
 * Если в базе исторически образовались дубли (например '+7 777 ...' и '+7777...'),
 * автоматически объединяет их и суммирует bonus_balance.
 */
export async function findOrMergeClientByPhone(params: {
  businessId: string;
  rawPhone: string;
  createIfMissing?: boolean;
  clientName?: string;
  initialSpent?: number;
  readOnly?: boolean;
  userId?: string | null;
}): Promise<UnifiedClientRecord | null> {
  const { businessId, rawPhone } = params;
  if (!businessId || !rawPhone) return null;

  const canonicalPhone = normalizeKzPhoneForCashback(rawPhone);
  const tail10 = extractPhoneTail10(rawPhone);
  if (!canonicalPhone || canonicalPhone === "Не указан" || canonicalPhone === "Ожидает клиента") {
    return null;
  }

  const admin = getSupabaseAdmin();

  let matchedRows: UnifiedClientRecord[] = [];
  if (tail10) {
    const { data: candidates } = await admin
      .from("clients")
      .select("id, business_id, name, phone, orders_count, total_spent, bonus_balance, bonus_expires_at, last_order_at")
      .eq("business_id", businessId)
      .ilike("phone", `%${tail10.slice(-7)}%`);

    if (Array.isArray(candidates)) {
      matchedRows = (candidates as UnifiedClientRecord[]).filter(
        (c) => extractPhoneTail10(c.phone) === tail10
      );
    }
  } else {
    const { data: exactRows } = await admin
      .from("clients")
      .select("id, business_id, name, phone, orders_count, total_spent, bonus_balance, bonus_expires_at, last_order_at")
      .eq("business_id", businessId)
      .eq("phone", canonicalPhone);

    if (Array.isArray(exactRows)) {
      matchedRows = exactRows as UnifiedClientRecord[];
    }
  }

  if (matchedRows.length > 0) {
    // Сортируем: приоритет записи с ненулевым балансом и нормальным именем
    matchedRows.sort((a, b) => {
      const balDiff = Number(b.bonus_balance || 0) - Number(a.bonus_balance || 0);
      if (balDiff !== 0) return balDiff;
      const aGeneric = !a.name || a.name.startsWith("Клиент");
      const bGeneric = !b.name || b.name.startsWith("Клиент");
      if (aGeneric !== bGeneric) return aGeneric ? 1 : -1;
      return 0;
    });

    const primary = matchedRows[0];
    if (params.readOnly) return primary;

    if (matchedRows.length > 1) {
      let totalOrders = 0;
      let totalSpent = 0;
      let totalBonus = 0;
      let bestName = primary.name || "Клиент";

      for (const row of matchedRows) {
        totalOrders += Number(row.orders_count || 0);
        totalSpent += Number(row.total_spent || 0);
        totalBonus += Math.max(0, Math.round(Number(row.bonus_balance || 0)));
        if (row.name && !row.name.startsWith("Клиент") && bestName.startsWith("Клиент")) {
          bestName = row.name;
        }
      }

      for (let i = 1; i < matchedRows.length; i++) {
        const dup = matchedRows[i];
        await admin
          .from("cashback_transactions")
          .update({ client_id: primary.id })
          .eq("client_id", dup.id);
        await admin
          .from("orders")
          .update({ client_id: primary.id })
          .eq("client_id", dup.id);
        await admin
          .from("business_invoices")
          .update({ client_id: primary.id })
          .eq("client_id", dup.id);
        await admin.from("clients").delete().eq("id", dup.id);
      }

      await admin
        .from("clients")
        .update({
          phone: canonicalPhone,
          name: bestName,
          orders_count: totalOrders,
          total_spent: totalSpent,
          bonus_balance: totalBonus,
        })
        .eq("id", primary.id);

      return {
        ...primary,
        phone: canonicalPhone,
        name: bestName,
        orders_count: totalOrders,
        total_spent: totalSpent,
        bonus_balance: totalBonus,
      };
    }

    if (primary.phone !== canonicalPhone) {
      await admin
        .from("clients")
        .update({ phone: canonicalPhone })
        .eq("id", primary.id);
      primary.phone = canonicalPhone;
    }

    return primary;
  }

  if (!params.createIfMissing) {
    return null;
  }

  const nowIso = new Date().toISOString();
  const { data: created } = await admin
    .from("clients")
    .insert({
      business_id: businessId,
      user_id: params.userId || null,
      name: String(params.clientName || "Клиент").trim() || "Клиент",
      phone: canonicalPhone,
      orders_count: 1,
      total_spent: Math.max(0, Number(params.initialSpent || 0)),
      last_order_at: nowIso,
      bonus_balance: 0,
    })
    .select("id, business_id, name, phone, orders_count, total_spent, bonus_balance, bonus_expires_at, last_order_at")
    .single();

  return (created as UnifiedClientRecord) || null;
}

export function getEffectiveBonusBalance(params: {
  bonusBalance?: number | null;
  bonusExpiresAt?: string | null;
  expireDays?: number | null;
}): number {
  const rawBalance = Math.max(0, Math.round(Number(params.bonusBalance || 0)));
  if (rawBalance <= 0) return 0;
  if (
    params.expireDays &&
    params.expireDays > 0 &&
    params.bonusExpiresAt
  ) {
    const expTime = new Date(params.bonusExpiresAt).getTime();
    if (Number.isFinite(expTime) && expTime < Date.now()) {
      return 0;
    }
  }
  return rawBalance;
}

export function calculateCashbackBreakdown(params: {
  orderSubtotalBeforeBonus: number;
  clientAvailableBalance: number;
  cashbackEnabled: boolean;
  cashbackPercent: number;
  maxRedeemPercent: number;
  useBonus: boolean;
  requestedBonusAmount?: number;
}): {
  maxRedeemable: number;
  bonusSpent: number;
  payableAmount: number;
  bonusEarned: number;
} {
  const base = Math.max(0, Math.round(Number(params.orderSubtotalBeforeBonus || 0)));
  if (!params.cashbackEnabled || base <= 0) {
    return {
      maxRedeemable: 0,
      bonusSpent: 0,
      payableAmount: base,
      bonusEarned: 0,
    };
  }

  const redeemPct = Math.min(100, Math.max(0, Number(params.maxRedeemPercent ?? 50)));
  const earnPct = Math.min(100, Math.max(0, Number(params.cashbackPercent ?? 5)));
  const avail = Math.max(0, Math.round(Number(params.clientAvailableBalance || 0)));

  const maxByOrder = Math.floor((base * redeemPct) / 100);
  const maxRedeemable = Math.min(avail, maxByOrder, base);

  let bonusSpent = 0;
  if (params.useBonus && maxRedeemable > 0) {
    if (
      typeof params.requestedBonusAmount === "number" &&
      params.requestedBonusAmount > 0
    ) {
      bonusSpent = Math.min(maxRedeemable, Math.round(params.requestedBonusAmount));
    } else {
      bonusSpent = maxRedeemable;
    }
  }

  const payableAmount = Math.max(0, base - bonusSpent);
  const bonusEarned = Math.floor((payableAmount * earnPct) / 100);

  return {
    maxRedeemable,
    bonusSpent,
    payableAmount,
    bonusEarned,
  };
}

export async function redeemClientBonusForOrder(params: {
  businessId: string;
  clientId: string;
  orderId?: string | null;
  orderCode: string;
  requestedBonusSpent: number;
  expireDays?: number | null;
}): Promise<number> {
  const wanted = Math.max(0, Math.round(Number(params.requestedBonusSpent || 0)));
  if (!params.businessId || !params.clientId || wanted <= 0) return 0;

  try {
    const admin = getSupabaseAdmin();
    const { data: client } = await admin
      .from("clients")
      .select("id, bonus_balance, bonus_expires_at")
      .eq("id", params.clientId)
      .eq("business_id", params.businessId)
      .maybeSingle();

    if (!client) return 0;

    const currentBalance = getEffectiveBonusBalance({
      bonusBalance: client.bonus_balance,
      bonusExpiresAt: client.bonus_expires_at,
      expireDays: params.expireDays,
    });

    const actualSpent = Math.min(currentBalance, wanted);
    if (actualSpent <= 0) return 0;

    const nextBalance = Math.max(0, currentBalance - actualSpent);
    await admin
      .from("clients")
      .update({ bonus_balance: nextBalance })
      .eq("id", client.id);

    await admin.from("cashback_transactions").insert({
      business_id: params.businessId,
      client_id: client.id,
      order_id: params.orderId || null,
      order_code: params.orderCode || "",
      type: "spend",
      amount: -actualSpent,
      balance_after: nextBalance,
      note: params.orderCode
        ? `Списано при оплате ${params.orderCode}`
        : "Списано при оформлении заказа",
    });

    return actualSpent;
  } catch {
    return 0;
  }
}

export async function awardCashbackForPaidOrder(orderId: string): Promise<{
  awarded: number;
  welcomeAwarded: number;
}> {
  if (!orderId) return { awarded: 0, welcomeAwarded: 0 };

  try {
    const admin = getSupabaseAdmin();
    const { data: order } = await admin
      .from("orders")
      .select(
        "id, order_code, business_id, client_id, client_phone, client_name, total_price, payment_status, bonus_earned, cashback_awarded_at"
      )
      .eq("id", orderId)
      .maybeSingle();

    if (!order || order.payment_status !== "paid" || order.cashback_awarded_at) {
      return { awarded: 0, welcomeAwarded: 0 };
    }

    const { data: biz } = await admin
      .from("businesses")
      .select(
        "id, cashback_enabled, cashback_percent, cashback_welcome_bonus, cashback_expire_days, invoice_cashback_enabled"
      )
      .eq("id", order.business_id)
      .maybeSingle();

    const nowIso = new Date().toISOString();
    const isInvoiceOrder = String(order.order_code || "").toUpperCase().startsWith("INV-");
    const allowedForOrder =
      Boolean(biz?.cashback_enabled) &&
      (!isInvoiceOrder || biz?.invoice_cashback_enabled !== false);

    if (!biz || !allowedForOrder) {
      await admin
        .from("orders")
        .update({ cashback_awarded_at: nowIso })
        .eq("id", order.id);
      return { awarded: 0, welcomeAwarded: 0 };
    }

    let clientId = order.client_id ? String(order.client_id) : "";
    const unified = await findOrMergeClientByPhone({
      businessId: order.business_id,
      rawPhone: order.client_phone || "",
      createIfMissing: !clientId,
      clientName: order.client_name || "Клиент",
      initialSpent: Number(order.total_price || 0),
    });

    if (unified?.id) {
      clientId = unified.id;
      if (order.client_id !== clientId) {
        await admin
          .from("orders")
          .update({ client_id: clientId })
          .eq("id", order.id);
      }
    }

    if (!clientId) {
      await admin
        .from("orders")
        .update({ cashback_awarded_at: nowIso })
        .eq("id", order.id);
      return { awarded: 0, welcomeAwarded: 0 };
    }

    const { data: client } = await admin
      .from("clients")
      .select("id, bonus_balance, bonus_expires_at")
      .eq("id", clientId)
      .maybeSingle();

    if (!client) {
      return { awarded: 0, welcomeAwarded: 0 };
    }

    const expireDays =
      biz.cashback_expire_days && Number(biz.cashback_expire_days) > 0
        ? Number(biz.cashback_expire_days)
        : null;

    let runningBalance = getEffectiveBonusBalance({
      bonusBalance: client.bonus_balance,
      bonusExpiresAt: client.bonus_expires_at,
      expireDays,
    });

    const pct = Math.min(100, Math.max(0, Number(biz.cashback_percent ?? 5)));
    const paidTotal = Math.max(0, Math.round(Number(order.total_price || 0)));
    const computedEarn = Math.floor((paidTotal * pct) / 100);
    const earnAmount =
      Number(order.bonus_earned || 0) > 0
        ? Number(order.bonus_earned)
        : computedEarn;

    if (earnAmount > 0) {
      runningBalance += earnAmount;
      await admin.from("cashback_transactions").insert({
        business_id: order.business_id,
        client_id: client.id,
        order_id: order.id,
        order_code: order.order_code || "",
        type: "earn",
        amount: earnAmount,
        balance_after: runningBalance,
        note: `Кэшбэк ${pct}% за заказ ${order.order_code || ""}`.trim(),
      });
    }

    let welcomeAwarded = 0;
    const welcomeCfg = Math.max(0, Math.round(Number(biz.cashback_welcome_bonus || 0)));
    if (welcomeCfg > 0) {
      const { count: priorAwardedCount } = await admin
        .from("cashback_transactions")
        .select("id", { count: "exact", head: true })
        .eq("business_id", order.business_id)
        .eq("client_id", client.id)
        .eq("type", "welcome");

      if ((priorAwardedCount || 0) === 0) {
        welcomeAwarded = welcomeCfg;
        runningBalance += welcomeAwarded;
        await admin.from("cashback_transactions").insert({
          business_id: order.business_id,
          client_id: client.id,
          order_id: order.id,
          order_code: order.order_code || "",
          type: "welcome",
          amount: welcomeAwarded,
          balance_after: runningBalance,
          note: `Приветственный бонус за 1-й оплаченный заказ ${order.order_code || ""}`.trim(),
        });
      }
    }

    const nextExpiresAt = expireDays
      ? new Date(Date.now() + expireDays * 86400 * 1000).toISOString()
      : null;

    await admin
      .from("clients")
      .update({
        bonus_balance: runningBalance,
        bonus_expires_at: nextExpiresAt,
      })
      .eq("id", client.id);

    const totalEarnedOnOrder = earnAmount + welcomeAwarded;
    await admin
      .from("orders")
      .update({
        bonus_earned: totalEarnedOnOrder,
        cashback_awarded_at: nowIso,
      })
      .eq("id", order.id);

    if (isInvoiceOrder) {
      await admin
        .from("business_invoices")
        .update({ bonus_earned: totalEarnedOnOrder })
        .eq("business_id", order.business_id)
        .eq("code", order.order_code);
    }

    return { awarded: earnAmount, welcomeAwarded };
  } catch {
    return { awarded: 0, welcomeAwarded: 0 };
  }
}

export async function refundBonusForCancelledOrder(orderId: string): Promise<number> {
  if (!orderId) return 0;

  try {
    const admin = getSupabaseAdmin();
    const { data: order } = await admin
      .from("orders")
      .select(
        "id, order_code, business_id, client_id, payment_status, bonus_spent, cashback_refunded_at"
      )
      .eq("id", orderId)
      .maybeSingle();

    const spent = Math.max(0, Math.round(Number(order?.bonus_spent || 0)));
    if (
      !order ||
      !order.client_id ||
      spent <= 0 ||
      order.payment_status === "paid" ||
      order.cashback_refunded_at
    ) {
      return 0;
    }

    const { data: client } = await admin
      .from("clients")
      .select("id, bonus_balance")
      .eq("id", order.client_id)
      .maybeSingle();

    if (!client) return 0;

    const nextBalance = Math.max(0, Math.round(Number(client.bonus_balance || 0))) + spent;
    await admin
      .from("clients")
      .update({ bonus_balance: nextBalance })
      .eq("id", client.id);

    await admin.from("cashback_transactions").insert({
      business_id: order.business_id,
      client_id: client.id,
      order_id: order.id,
      order_code: order.order_code || "",
      type: "refund",
      amount: spent,
      balance_after: nextBalance,
      note: `Возврат бонусов при отмене ${order.order_code || "заказа"}`,
    });

    await admin
      .from("orders")
      .update({ cashback_refunded_at: new Date().toISOString() })
      .eq("id", order.id);

    return spent;
  } catch {
    return 0;
  }
}

export async function adjustClientBonusManually(params: {
  businessId: string;
  clientId: string;
  mode: "add" | "deduct";
  amount: number;
  note?: string;
}): Promise<{ ok: boolean; balanceAfter?: number; error?: string }> {
  const cleanAmount = Math.max(0, Math.round(Number(params.amount || 0)));
  if (!params.businessId || !params.clientId || cleanAmount <= 0) {
    return { ok: false, error: "Укажите корректную сумму бонусов" };
  }

  try {
    const admin = getSupabaseAdmin();
    const { data: client } = await admin
      .from("clients")
      .select("id, bonus_balance")
      .eq("id", params.clientId)
      .eq("business_id", params.businessId)
      .maybeSingle();

    if (!client) {
      return { ok: false, error: "Клиент не найден" };
    }

    const cur = Math.max(0, Math.round(Number(client.bonus_balance || 0)));
    const delta = params.mode === "add" ? cleanAmount : -Math.min(cur, cleanAmount);
    if (params.mode === "deduct" && cur <= 0) {
      return { ok: false, error: "У клиента сейчас 0 ₸ бонусов" };
    }

    const balanceAfter = Math.max(0, cur + delta);
    const { error: updErr } = await admin
      .from("clients")
      .update({ bonus_balance: balanceAfter })
      .eq("id", client.id);

    if (updErr) {
      return { ok: false, error: updErr.message };
    }

    await admin.from("cashback_transactions").insert({
      business_id: params.businessId,
      client_id: client.id,
      order_code: "",
      type: params.mode === "add" ? "manual_add" : "manual_deduct",
      amount: delta,
      balance_after: balanceAfter,
      note:
        String(params.note || "").trim() ||
        (params.mode === "add"
          ? "Начислено вручную менеджером"
          : "Списано вручную менеджером"),
    });

    return { ok: true, balanceAfter };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Ошибка изменения бонусов",
    };
  }
}
