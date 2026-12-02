import { NextRequest, NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { evaluateClientDelivery } from "@/lib/deliveryPricing";
import { calculateCashbackBreakdown, findOrMergeClientByPhone, getEffectiveBonusBalance, redeemClientBonusForOrder } from "@/lib/cashback";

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
  { params }: { params: Promise<{ code: string }> | { code: string } }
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

    if (cashbackEnabled && (invoice.client_id || lookupPhone)) {
      let clientRow: {
        id: string;
        bonus_balance?: number | null;
        bonus_expires_at?: string | null;
      } | null = null;

      if (lookupPhone) {
        clientRow = await findOrMergeClientByPhone({
          businessId: invoice.business_id,
          rawPhone: lookupPhone,
          createIfMissing: false,
        });
      }
      if (!clientRow && invoice.client_id) {
        const { data: cById } = await admin
          .from("clients")
          .select("id, phone, bonus_balance, bonus_expires_at")
          .eq("id", invoice.client_id)
          .maybeSingle();
        if (cById?.phone) {
          clientRow =
            (await findOrMergeClientByPhone({
              businessId: invoice.business_id,
              rawPhone: cById.phone,
              createIfMissing: false,
            })) || cById;
        } else {
          clientRow = cById;
        }
      }

      if (clientRow) {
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

    return NextResponse.json({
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
  { params }: { params: Promise<{ code: string }> | { code: string } }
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
    let clientRecord: {
      id: string;
      orders_count?: number | null;
      total_spent?: number | null;
      bonus_balance?: number | null;
      bonus_expires_at?: string | null;
    } | null = null;

    if (formattedPhone) {
      const unifiedCli = await findOrMergeClientByPhone({
        businessId: invoice.business_id,
        rawPhone: formattedPhone,
        createIfMissing: true,
        clientName: "Клиент (по счёту)",
        initialSpent: rawTotalBeforeBonus,
      });
      if (unifiedCli) {
        clientId = unifiedCli.id;
        clientRecord = unifiedCli;
      }
    } else if (clientId) {
      const { data: existingById } = await admin
        .from("clients")
        .select("*")
        .eq("id", clientId)
        .maybeSingle();
      clientRecord = existingById || null;
    }

    const invoiceCashbackAllowed =
      typeof invoice.cashback_enabled === "boolean"
        ? invoice.cashback_enabled
        : biz.invoice_cashback_enabled !== false;
    const isInvoiceCashbackEnabled =
      Boolean(biz.cashback_enabled) && invoiceCashbackAllowed;

    const expireDays =
      biz.cashback_expire_days && Number(biz.cashback_expire_days) > 0
        ? Number(biz.cashback_expire_days)
        : null;

    const alreadySpentOnInvoice = Math.max(0, Math.round(Number(invoice.bonus_spent || 0)));
    const clientAvailBonus = clientRecord
      ? getEffectiveBonusBalance({
          bonusBalance: clientRecord.bonus_balance,
          bonusExpiresAt: clientRecord.bonus_expires_at,
          expireDays,
        })
      : 0;

    const cbCalc = calculateCashbackBreakdown({
      orderSubtotalBeforeBonus: rawTotalBeforeBonus,
      clientAvailableBalance: alreadySpentOnInvoice > 0 ? 0 : clientAvailBonus,
      cashbackEnabled: isInvoiceCashbackEnabled,
      cashbackPercent: Number(biz.cashback_percent ?? 5),
      maxRedeemPercent: Number(biz.cashback_max_redeem_percent ?? 50),
      useBonus: alreadySpentOnInvoice > 0 ? false : useBonus,
    });

    const appliedBonusSpent =
      alreadySpentOnInvoice > 0 ? alreadySpentOnInvoice : cbCalc.bonusSpent;
    const totalPrice = Math.max(0, rawTotalBeforeBonus - appliedBonusSpent);
    const expectedBonusEarned = isInvoiceCashbackEnabled
      ? Math.floor((totalPrice * Math.min(100, Math.max(0, Number(biz.cashback_percent ?? 5)))) / 100)
      : 0;

    if (clientRecord && !invoice.client_id && formattedPhone) {
      await admin
        .from("clients")
        .update({
          orders_count: (clientRecord.orders_count || 0) + 1,
          total_spent: (clientRecord.total_spent || 0) + totalPrice,
          last_order_at: new Date().toISOString(),
        })
        .eq("id", clientRecord.id);
    }

    const paymentMethodLabel =
      provider === "kaspi"
        ? "Kaspi Pay"
        : provider === "halyk"
        ? "Halyk ePay"
        : "Freedom Pay";

    const phoneForOrder = formattedPhone || invoice.client_phone || "Не указан";
    const cleanInvoiceComment = String(invoice.comment || "").trim();

    const { data: existingOrder } = await admin
      .from("orders")
      .select("id, notified_at")
      .eq("business_id", invoice.business_id)
      .eq("order_code", invoice.code)
      .maybeSingle();

    let orderId = existingOrder?.id || "";

    if (existingOrder) {
      await admin
        .from("orders")
        .update({
          client_id: clientId,
          client_name: "Счёт на оплату",
          client_phone: phoneForOrder,
          comment: cleanInvoiceComment,
          total_price: totalPrice,
          bonus_spent: appliedBonusSpent,
          bonus_earned: expectedBonusEarned,
          payment_method: paymentMethodLabel,
          payment_provider: provider,
          delivery_method: finalDeliveryMethod,
          delivery_fee: deliveryFee,
          delivery_address: cleanAddress,
        })
        .eq("id", existingOrder.id);
    } else {
      const { data: createdOrder, error: orderErr } = await admin
        .from("orders")
        .insert({
          order_code: invoice.code,
          business_id: invoice.business_id,
          client_id: clientId,
          client_name: "Счёт на оплату",
          client_phone: phoneForOrder,
          comment: cleanInvoiceComment,
          items: [
            {
              name: invoice.title,
              price: baseAmount,
              quantity: 1,
            },
          ],
          total_price: totalPrice,
          bonus_spent: appliedBonusSpent,
          bonus_earned: expectedBonusEarned,
          status: "new",
          source: "invoice",
          payment_method: paymentMethodLabel,
          payment_provider: provider,
          payment_status: "unpaid",
          delivery_method: finalDeliveryMethod,
          delivery_fee: deliveryFee,
          delivery_address: cleanAddress,
        })
        .select("id")
        .single();

      if (orderErr || !createdOrder) {
        return NextResponse.json(
          { error: orderErr?.message || "Не удалось подготовить платёж" },
          { status: 500 }
        );
      }
      orderId = createdOrder.id;
    }

    if (alreadySpentOnInvoice === 0 && appliedBonusSpent > 0 && clientId) {
      const actualDeducted = await redeemClientBonusForOrder({
        businessId: invoice.business_id,
        clientId,
        orderId,
        orderCode: invoice.code,
        requestedBonusSpent: appliedBonusSpent,
        expireDays,
      });
      if (actualDeducted !== appliedBonusSpent) {
        const adjTotal = Math.max(0, rawTotalBeforeBonus - actualDeducted);
        await admin
          .from("orders")
          .update({ bonus_spent: actualDeducted, total_price: adjTotal })
          .eq("id", orderId);
      }
    }

    await admin
      .from("business_invoices")
      .update({
        order_id: orderId,
        client_id: clientId,
        client_phone: formattedPhone || invoice.client_phone || "",
        payment_provider: provider,
        delivery_method: finalDeliveryMethod,
        delivery_fee: deliveryFee,
        delivery_address: cleanAddress,
        bonus_spent: appliedBonusSpent,
        bonus_earned: expectedBonusEarned,
      })
      .eq("id", invoice.id);

    // Вариант А: для Kaspi Pay не шлём раннее уведомление без чека —
    // единая карточка с фото/PDF чека и кнопкой «Подтвердить оплату» уйдёт в /api/orders/receipt

    return NextResponse.json({
      ok: true,
      provider,
      orderId,
      orderCode: invoice.code,
      businessId: invoice.business_id,
      totalPrice,
      bonusSpent: appliedBonusSpent,
      bonusEarned: expectedBonusEarned,
      kaspiPayLink: provider === "kaspi" ? biz.kaspi_pay_link.trim() : "",
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Ошибка инициализации оплаты" },
      { status: 500 }
    );
  }
}
