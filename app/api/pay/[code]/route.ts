import { accessJson, verifiedOrderBuyer } from "@/lib/orderAccess";
import { NextRequest, NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { evaluateClientDelivery } from "@/lib/deliveryPricing";
import { ownsBonusAccount, findClientByPhone, getEffectiveBonusBalance } from "@/lib/cashback";

export const dynamic = "force-dynamic";

function normalizeKzPhone(raw: string): string {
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
  return raw.trim();
}

function isValidOptionalPhone(raw: string): boolean {
  const digits = String(raw || "").replace(/\D/g, "");
  return digits.length >= 10 && digits.length <= 15;
}

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ code: string }> }
) {
  try {
    const resolved = await Promise.resolve(params);
    const code = decodeURIComponent(resolved.code || "").trim().toUpperCase();
    if (!code) {
      return NextResponse.json({ error: "Счёт не найден" }, { status: 404 });
    }

    const admin = getSupabaseAdmin();
    const { data: invoice, error: invErr } = await admin
      .from("business_invoices")
      .select("*")
      .eq("code", code)
      .maybeSingle();

    if (invErr || !invoice) {
      return NextResponse.json({ error: "Счёт не найден или удалён" }, { status: 404 });
    }

    const { data: biz, error: bizErr } = await admin
      .from("businesses")
      .select("*")
      .eq("id", invoice.business_id)
      .maybeSingle();

    if (bizErr || !biz) {
      return NextResponse.json({ error: "Магазин не найден" }, { status: 404 });
    }

    const { data: linkedOrder } = await admin
      .from("orders")
      .select("id, payment_status, receipt_url, payment_provider, client_phone, delivery_method, delivery_fee, delivery_address")
      .eq("business_id", invoice.business_id)
      .eq("source", "invoice")
      .eq("order_code", invoice.code)
      .maybeSingle();

    if (linkedOrder) {
      const nextStatus = linkedOrder.payment_status || invoice.payment_status;
      const nextReceipt = linkedOrder.receipt_url || invoice.receipt_url || "";
      const nextProvider = linkedOrder.payment_provider || invoice.payment_provider || "";
      const nextPhone =
        linkedOrder.client_phone &&
        linkedOrder.client_phone !== "Не указан" &&
        linkedOrder.client_phone !== "Ожидает клиента"
          ? linkedOrder.client_phone
          : invoice.client_phone || "";

      if (
        nextStatus !== invoice.payment_status ||
        nextReceipt !== (invoice.receipt_url || "") ||
        nextProvider !== (invoice.payment_provider || "")
      ) {
        invoice.payment_status = nextStatus;
        invoice.receipt_url = nextReceipt;
        invoice.payment_provider = nextProvider;
        invoice.client_phone = nextPhone;
        if (nextStatus === "paid" && !invoice.paid_at) {
          invoice.paid_at = new Date().toISOString();
        }
        await admin
          .from("business_invoices")
          .update({
            order_id: linkedOrder.id,
            payment_status: nextStatus,
            receipt_url: nextReceipt,
            payment_provider: nextProvider,
            client_phone: nextPhone,
            paid_at: invoice.paid_at || null,
          })
          .eq("id", invoice.id);
      }
    }

    const baseAmount = Number(invoice.amount || 0);
    const deliveryEnabledOnInvoice =
      typeof invoice.delivery_enabled === "boolean"
        ? invoice.delivery_enabled
        : Boolean(biz.invoice_delivery_enabled);

    const deliveryEval = evaluateClientDelivery(
      {
        ...biz,
        delivery_enabled: deliveryEnabledOnInvoice,
      },
      baseAmount
    );

    const queryPhoneRaw = String(req.nextUrl.searchParams.get("phone") || "").trim();
    const lookupPhone = queryPhoneRaw
      ? normalizeKzPhone(queryPhoneRaw)
      : invoice.client_phone
      ? normalizeKzPhone(invoice.client_phone)
      : "";

    const invoiceCashbackAllowed =
      typeof invoice.cashback_enabled === "boolean"
        ? invoice.cashback_enabled
        : biz.invoice_cashback_enabled !== false;
    const cashbackEnabled = Boolean(biz.cashback_enabled) && invoiceCashbackAllowed;
    const cashbackPercent = Number(biz.cashback_percent ?? 5);
    const cashbackMaxRedeemPercent = Number(biz.cashback_max_redeem_percent ?? 50);
    const cashbackWelcomeBonus = Number(biz.cashback_welcome_bonus ?? 0);
    const cashbackExpireDays =
      biz.cashback_expire_days && Number(biz.cashback_expire_days) > 0
        ? Number(biz.cashback_expire_days)
        : null;

    let clientBonusBalance = 0;
    let clientBonusTransactions: unknown[] = [];

    const buyer = await verifiedOrderBuyer(req);
    if (buyer && cashbackEnabled && (invoice.client_id || lookupPhone)) {
      let clientRow: {
        id: string;
        bonus_balance?: number | null;
        bonus_expires_at?: string | null;
      } | null = null;

      if (invoice.client_id) {
        const {data,error} = await admin.from("clients")
          .select("id, bonus_balance, bonus_expires_at")
          .eq("id", invoice.client_id).eq("business_id", invoice.business_id)
          .eq("user_id", buyer).maybeSingle();
        if (error) throw error;
        clientRow = data;
      } else if (lookupPhone) {
        clientRow = await findClientByPhone({
          businessId: invoice.business_id, buyer, rawPhone: lookupPhone,
          createIfMissing: false,
        });
      }

      if (clientRow && await ownsBonusAccount(invoice.business_id,clientRow.id,buyer)) {
        clientBonusBalance = getEffectiveBonusBalance({
          bonusBalance: clientRow.bonus_balance,
          bonusExpiresAt: clientRow.bonus_expires_at,
          expireDays: cashbackExpireDays,
        });
        const { data: txData } = await admin
          .from("cashback_transactions")
          .select("id, type, amount, balance_after, order_code, note, created_at")
          .eq("business_id", invoice.business_id)
          .eq("client_id", clientRow.id)
          .order("created_at", { ascending: false })
          .limit(10);
        clientBonusTransactions = Array.isArray(txData) ? txData : [];
      }
    }

    const hasKaspi =
      Boolean(biz.kaspi_pay_link?.trim()) && biz.invoice_show_kaspi !== false;
    const hasHalykApi =
      Boolean(biz.halyk_api_enabled) && biz.invoice_show_halyk !== false;
    const hasFreedomApi =
      Boolean(biz.freedom_api_enabled) && biz.invoice_show_freedom !== false;

    return accessJson({
      ok: true,
      invoice: {
        id: invoice.id,
        code: invoice.code,
        title: invoice.title,
        amount: baseAmount,
        comment: invoice.comment || "",
        clientPhone: invoice.client_phone || "",
        paymentProvider: invoice.payment_provider || "",
        paymentStatus: invoice.payment_status || "unpaid",
        receiptUrl: invoice.receipt_url || "",
        orderId: linkedOrder?.id || invoice.order_id || "",
        deliveryMethod: invoice.delivery_method || linkedOrder?.delivery_method || "",
        deliveryFee: Number(invoice.delivery_fee ?? linkedOrder?.delivery_fee ?? 0),
        deliveryAddress: invoice.delivery_address || linkedOrder?.delivery_address || "",
        bonusSpent: Number(invoice.bonus_spent || 0),
        bonusEarned: Number(invoice.bonus_earned || 0),
        createdAt: invoice.created_at,
        paidAt: invoice.paid_at || null,
      },
      cashback: {
        enabled: cashbackEnabled,
        percent: cashbackPercent,
        maxRedeemPercent: cashbackMaxRedeemPercent,
        welcomeBonus: cashbackWelcomeBonus,
        clientBalance: clientBonusBalance,
        transactions: clientBonusTransactions,
      },
      business: {
        id: biz.id,
        name: biz.name,
        slug: biz.slug,
        city: biz.city || "",
        category: biz.category || "",
        tagline: biz.tagline || "",
        logoUrl: biz.logo_url || "",
        phone: biz.phone || "",
        whatsapp: biz.whatsapp || "",
        telegram: biz.telegram || "",
        instagram: biz.instagram || "",
        address: biz.address || "",
        address2gis: biz.address_2gis || "",
        workingHours: biz.working_hours || "",
        kaspiPayLink: hasKaspi ? biz.kaspi_pay_link.trim() : "",
        brandColor: biz.brand_color || "#0071E3",
      },
      slideConfig: {
        showLogo: biz.invoice_show_logo !== false,
        showAddress: biz.invoice_show_address !== false,
        showContacts: biz.invoice_show_contacts !== false,
        showClientPhone: biz.invoice_show_client_phone !== false,
        deliveryEnabled: deliveryEnabledOnInvoice,
        deliveryFee: deliveryEval.fee,
        deliveryIsFree: deliveryEval.isFree,
        deliveryLabel:
          deliveryEval.shortBadge ||
          (deliveryEval.isFree ? "Бесплатно" : `${deliveryEval.fee} ₸`),
      },
      availableMethods: {
        kaspi: hasKaspi,
        halyk: hasHalykApi,
        freedom: hasFreedomApi,
      },
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Ошибка загрузки счёта" },
      { status: 500 }
    );
  }
}

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ code: string }> }
) {
  try {
    const resolved = await Promise.resolve(params);
    const code = decodeURIComponent(resolved.code || "").trim().toUpperCase();
    if (!code) {
      return NextResponse.json({ error: "Счёт не найден" }, { status: 404 });
    }

    const body = await req.json().catch(() => ({}));
    const provider = String(body?.provider || "").trim().toLowerCase();
    const rawPhone = String(body?.clientPhone || "").trim();
    const requestedDelivery = String(body?.deliveryMethod || "").trim();
    const rawAddress = String(body?.deliveryAddress || "").trim().slice(0, 260);
    const useBonus = Boolean(body?.useBonus);

    if (!["kaspi", "halyk", "freedom"].includes(provider)) {
      return NextResponse.json({ error: "Выберите способ оплаты" }, { status: 400 });
    }

    if (rawPhone && !isValidOptionalPhone(rawPhone)) {
      return NextResponse.json(
        { error: "Проверьте формат номера телефона (например: +7 707 123 45 67)" },
        { status: 400 }
      );
    }

    const admin = getSupabaseAdmin();
    const { data: invoice, error: invErr } = await admin
      .from("business_invoices")
      .select("*")
      .eq("code", code)
      .maybeSingle();

    if (invErr || !invoice) {
      return NextResponse.json({ error: "Счёт не найден" }, { status: 404 });
    }

    if (invoice.payment_status === "paid") {
      return NextResponse.json(
        { error: "Этот счёт уже оплачен" },
        { status: 400 }
      );
    }

    const [bizRes, chanRes] = await Promise.all([
      admin
        .from("businesses")
        .select("*")
        .eq("id", invoice.business_id)
        .maybeSingle(),
      Promise.resolve({ data: null }),
    ]);

    const biz = bizRes.data;
    if (!biz) {
      return NextResponse.json({ error: "Магазин не найден" }, { status: 404 });
    }

    if (provider === "kaspi" && (!biz.kaspi_pay_link?.trim() || biz.invoice_show_kaspi === false)) {
      return NextResponse.json({ error: "Kaspi Pay недоступен для этого счёта" }, { status: 400 });
    }
    if (provider === "halyk" && (!biz.halyk_api_enabled || biz.invoice_show_halyk === false)) {
      return NextResponse.json({ error: "Halyk ePay недоступен для этого счёта" }, { status: 400 });
    }
    if (provider === "freedom" && (!biz.freedom_api_enabled || biz.invoice_show_freedom === false)) {
      return NextResponse.json({ error: "Freedom Pay недоступен для этого счёта" }, { status: 400 });
    }

    const baseAmount = Number(invoice.amount || 0);
    const deliveryEnabledOnInvoice =
      typeof invoice.delivery_enabled === "boolean"
        ? invoice.delivery_enabled
        : Boolean(biz.invoice_delivery_enabled);

    let finalDeliveryMethod = "Счёт на оплату";
    let deliveryFee = 0;
    let cleanAddress = "";

    if (deliveryEnabledOnInvoice) {
      if (requestedDelivery === "Доставка курьером") {
        if (!rawAddress) {
          return NextResponse.json(
            { error: "Укажите адрес доставки (улицу и номер дома)" },
            { status: 400 }
          );
        }
        const evalDeliv = evaluateClientDelivery(
          { ...biz, delivery_enabled: true },
          baseAmount
        );
        finalDeliveryMethod = "Доставка курьером";
        deliveryFee = evalDeliv.fee;
        cleanAddress = rawAddress;
      } else {
        finalDeliveryMethod = "Самовывоз";
        deliveryFee = 0;
        cleanAddress = "";
      }
    }

    const rawTotalBeforeBonus = baseAmount + deliveryFee;
    const formattedPhone = rawPhone ? normalizeKzPhone(rawPhone) : "";
    let clientId: string | null = invoice.client_id || null;
    const buyer = useBonus ? await verifiedOrderBuyer(req) : null;
    let alreadySpent = Number(invoice.bonus_spent || 0) > 0;
    // A previous ledger entry can survive an interrupted legacy invoice update.
    if (useBonus && !alreadySpent && invoice.order_id) {
      const {data,error} = await admin.from("cashback_transactions")
        .select("client_id").eq("order_id",invoice.order_id)
        .eq("business_id",invoice.business_id).eq("type","spend").lt("amount",0).limit(1);
      if (error) return accessJson({error:"Не удалось проверить списание."},503);
      alreadySpent = Boolean(data?.length);
    }
    if (formattedPhone && !clientId && !alreadySpent) {
      const unified = await findClientByPhone({
        businessId: invoice.business_id, buyer, rawPhone: formattedPhone, createIfMissing: !useBonus,
        clientName: "Клиент (по счёту)", initialSpent: rawTotalBeforeBonus,
      });
      clientId = unified?.id ?? (useBonus ? null : clientId);
    }
    if (useBonus && !alreadySpent && !await ownsBonusAccount(invoice.business_id, clientId, buyer)) {
      return accessJson({error:"Для списания войдите в аккаунт владельца бонусов."},403);
    }
    const label = provider === "kaspi" ? "Kaspi Pay" : provider === "halyk" ? "Halyk ePay" : "Freedom Pay";
    const { data: prepared, error: prepareError } = await admin.rpc("prepare_invoice_bonus_order", {
      p_business: invoice.business_id, p_invoice: invoice.id, p_client: clientId, p_use_bonus: useBonus && !alreadySpent,
      p_order: {
        verified_buyer: buyer,
        client_name: "Счёт на оплату", client_phone: formattedPhone || invoice.client_phone || "Не указан",
        comment: String(invoice.comment || "").trim(), payment_method: label, payment_provider: provider,
        delivery_method: finalDeliveryMethod, delivery_fee: deliveryFee, delivery_address: cleanAddress,
      },
    });
    if (prepareError) {
      if (prepareError.code === "42501") return accessJson({error:"Не подтверждено право на списание."},403);
      const paid = prepareError.message === "Счёт уже оплачен";
      return NextResponse.json({ error: paid ? prepareError.message : "Не удалось подготовить платёж" }, { status: paid ? 409 : 500 });
    }
    // Вариант А: для Kaspi Pay не шлём раннее уведомление без чека —
    // единая карточка с фото/PDF чека и кнопкой «Подтвердить оплату» уйдёт в /api/orders/receipt

    return NextResponse.json({
      ok: true,
      provider,
      orderId: prepared.orderId,
      orderCode: invoice.code,
      businessId: invoice.business_id,
      totalPrice: prepared.totalPrice,
      bonusSpent: prepared.bonusSpent,
      bonusEarned: prepared.bonusEarned,
      kaspiPayLink: provider === "kaspi" ? biz.kaspi_pay_link.trim() : "",
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Ошибка инициализации оплаты" },
      { status: 500 }
    );
  }
}
