import { NextRequest, NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import {
  notifyOwnerNewOrder,
  resolveOrderRecipientChatIds,
} from "@/lib/telegramNotify";
import { evaluateClientDelivery } from "@/lib/deliveryPricing";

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
  _req: NextRequest,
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
        createdAt: invoice.created_at,
        paidAt: invoice.paid_at || null,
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
      admin
        .from("business_channels")
        .select("owner_telegram_chat_id, telegram_order_recipients")
        .eq("business_id", invoice.business_id)
        .maybeSingle(),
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

    const totalPrice = baseAmount + deliveryFee;
    const formattedPhone = rawPhone ? normalizeKzPhone(rawPhone) : "";
    let clientId: string | null = invoice.client_id || null;

    if (formattedPhone) {
      const { data: existingClient } = await admin
        .from("clients")
        .select("*")
        .eq("business_id", invoice.business_id)
        .eq("phone", formattedPhone)
        .maybeSingle();

      if (existingClient) {
        clientId = existingClient.id;
        if (!invoice.client_id) {
          await admin
            .from("clients")
            .update({
              orders_count: (existingClient.orders_count || 0) + 1,
              total_spent: (existingClient.total_spent || 0) + totalPrice,
              last_order_at: new Date().toISOString(),
            })
            .eq("id", existingClient.id);
        }
      } else {
        const { data: newClient } = await admin
          .from("clients")
          .insert({
            business_id: invoice.business_id,
            name: "Клиент (по счёту)",
            phone: formattedPhone,
            orders_count: 1,
            total_spent: totalPrice,
            last_order_at: new Date().toISOString(),
          })
          .select("id")
          .single();
        clientId = newClient?.id || null;
      }
    }

    const paymentMethodLabel =
      provider === "kaspi"
        ? "Kaspi Pay"
        : provider === "halyk"
        ? "Halyk ePay"
        : "Freedom Pay";

    const phoneForOrder = formattedPhone || invoice.client_phone || "Не указан";
    const commentWithAddress = [
      invoice.comment || "",
      cleanAddress ? `Адрес доставки: ${cleanAddress}` : "",
    ]
      .filter(Boolean)
      .join(" | ");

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
          comment: commentWithAddress || `Счёт ${invoice.code}`,
          total_price: totalPrice,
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
          comment: commentWithAddress || `Счёт ${invoice.code}`,
          items: [
            {
              name: invoice.title,
              price: baseAmount,
              quantity: 1,
            },
          ],
          total_price: totalPrice,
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
      })
      .eq("id", invoice.id);

    if (provider === "kaspi" && !existingOrder?.notified_at) {
      const recipientChatIds = resolveOrderRecipientChatIds(
        chanRes.data?.owner_telegram_chat_id,
        chanRes.data?.telegram_order_recipients
      );
      if (recipientChatIds.length > 0) {
        await notifyOwnerNewOrder({
          chatIds: recipientChatIds,
          businessName: biz.name || "TIYIN OS",
          orderId,
          orderCode: invoice.code,
          source: "invoice",
          clientName: "Счёт на оплату",
          clientPhone: phoneForOrder,
          paymentMethod: "Kaspi Pay",
          paymentStatusLabel: "ожидает чек",
          deliveryMethod: finalDeliveryMethod,
          deliveryFee,
          comment: commentWithAddress,
          items: [{ name: invoice.title, price: baseAmount, quantity: 1 }],
          totalPrice,
        });
        await admin
          .from("orders")
          .update({ notified_at: new Date().toISOString() })
          .eq("id", orderId);
      }
    }

    return NextResponse.json({
      ok: true,
      provider,
      orderId,
      orderCode: invoice.code,
      businessId: invoice.business_id,
      totalPrice,
      kaspiPayLink: provider === "kaspi" ? biz.kaspi_pay_link.trim() : "",
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Ошибка инициализации оплаты" },
      { status: 500 }
    );
  }
}
