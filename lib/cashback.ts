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

    if (matchedRows.length === 1 && primary.phone === canonicalPhone) return primary;
    const { data, error } = await admin.rpc("merge_bonus_clients", {
      p_business: businessId, p_phone: canonicalPhone,
    });
    if (error) throw error;
    return (data as UnifiedClientRecord)?.id ? data as UnifiedClientRecord : null;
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

export async function awardCashbackForPaidOrder(orderId: string, businessId: string): Promise<{
  awarded: number;
  welcomeAwarded: number;
}> {
  if (!orderId || !businessId) return { awarded: 0, welcomeAwarded: 0 };
  const admin = getSupabaseAdmin();
  const { data: order, error } = await admin.from("orders")
    .select("client_id,client_name,client_phone,total_price,order_code,payment_status,cashback_awarded_at")
    .eq("id", orderId).eq("business_id", businessId).maybeSingle();
  if (error) throw error;
  if (!order || order.payment_status !== "paid" || order.cashback_awarded_at) return { awarded: 0, welcomeAwarded: 0 };
  const { data: business, error: businessError } = await admin.from("businesses")
    .select("cashback_enabled,invoice_cashback_enabled").eq("id", businessId).single();
  if (businessError) throw businessError;
  const enabled = business.cashback_enabled &&
    (!String(order.order_code).toUpperCase().startsWith("INV-") || business.invoice_cashback_enabled !== false);
  // Keep the client bound at checkout. A payment callback must not merge identities.
  const client = enabled && !order.client_id ? await findOrMergeClientByPhone({
    businessId, rawPhone: order.client_phone || "", createIfMissing: true, readOnly: true,
    clientName: order.client_name || "Клиент", initialSpent: order.total_price || 0,
  }) : null;
  const result = await admin.rpc("settle_order_bonus", {
    p_business: businessId, p_order: orderId, p_action: "award", p_client: order.client_id ?? client?.id ?? null,
  });
  if (result.error) throw result.error;
  return { awarded: result.data.awarded, welcomeAwarded: result.data.welcomeAwarded };
}

export async function refundBonusForCancelledOrder(orderId: string, businessId: string): Promise<number> {
  if (!orderId || !businessId) return 0;
  const { data, error } = await getSupabaseAdmin().rpc("settle_order_bonus", {
    p_business: businessId, p_order: orderId, p_action: "refund",
  });
  if (error) throw error;
  return data.refunded;
}

export async function adjustClientBonusManually(params: {
  businessId: string;
  clientId: string;
  requestId: string;
  mode: "add" | "deduct";
  amount: number;
  note?: string;
}): Promise<{ ok: boolean; balanceAfter?: number; error?: string }> {
  const amount = Math.round(params.amount);
  if (!Number.isSafeInteger(amount) || amount <= 0) return { ok: false, error: "Укажите корректную сумму бонусов" };
  const { data, error } = await getSupabaseAdmin().rpc("adjust_client_bonus", {
    p_business: params.businessId, p_client: params.clientId, p_request: params.requestId, p_mode: params.mode,
    p_amount: amount, p_note: params.note?.trim()
      || (params.mode === "add" ? "Начислено вручную менеджером" : "Списано вручную менеджером"),
  });
  if (error) return { ok: false, error: error.message };
  return { ok: true, balanceAfter: data };
}

// Only a direct customer account owns the ledger. A consumer_v1 link is display-only.
export async function ownsBonusAccount(business:string,client:string|null|undefined,buyer:string|null) {
  if (!buyer || !client) return false;
  const {data,error}=await getSupabaseAdmin().from("clients").select("id")
    .eq("business_id",business).eq("id",client).eq("user_id",buyer).maybeSingle();
  if(error) throw error;
  return data?.id===client;
}
