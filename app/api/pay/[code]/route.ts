import { NextRequest, NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import {
  notifyOwnerNewOrder,
  resolveOrderRecipientChatIds,
} from "@/lib/telegramNotify";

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

    const { data: biz } = await admin
      .from("businesses")
      .select(
        "id, name, slug, city, category, tagline, logo_url, phone, whatsapp, telegram, instagram, address, address_2gis, working_hours, kaspi_pay_link, halyk_api_enabled, freedom_api_enabled, brand_color"
      )
      .eq("id", invoice.business_id)
      .maybeSingle();

    if (!biz) {
      return NextResponse.json({ error: "Магазин не найден" }, { status: 404 });
    }

    // Синхронизируем статус из таблицы orders (если банк уже прислал вебхук или загружен чек)
    const { data: linkedOrder } = await admin
      .from("orders")
      .select("id, payment_status, receipt_url, payment_provider, client_phone")
      .eq("business_id", invoice.business_id)
      .eq("order_code", invoice.code)
      .maybeSingle();

    if (linkedOrder) {
      const nextStatus = linkedOrder.payment_status || invoice.payment_status;
      const nextReceipt = linkedOrder.receipt_url || invoice.receipt_url || "";
      const nextProvider = linkedOrder.payment_provider || invoice.payment_provider || "";
      const nextPhone =
        linkedOrder.client_phone && linkedOrder.client_phone !== "Не указан"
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

    const hasKaspi = Boolean(biz.kaspi_pay_link?.trim());
    const hasHalykApi = Boolean(biz.halyk_api_enabled);
    const hasFreedomApi = Boolean(biz.freedom_api_enabled);

    return NextResponse.json({
      ok: true,
      invoice: {
        id: invoice.id,
        code: invoice.code,
        title: invoice.title,
        amount: Number(invoice.amount),
        comment: invoice.comment || "",
        clientPhone: invoice.client_phone || "",
        paymentProvider: invoice.payment_provider || "",
        paymentStatus: invoice.payment_status || "unpaid",
        receiptUrl: invoice.receipt_url || "",
        orderId: linkedOrder?.id || invoice.order_id || "",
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
        .select("id, name, slug, kaspi_pay_link, halyk_api_enabled, freedom_api_enabled")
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

    if (provider === "kaspi" && !biz.kaspi_pay_link?.trim()) {
      return NextResponse.json({ error: "Kaspi Pay не подключён у этого магазина" }, { status: 400 });
    }
    if (provider === "halyk" && !biz.halyk_api_enabled) {
      return NextResponse.json({ error: "Halyk ePay не подключён у этого магазина" }, { status: 400 });
    }
    if (provider === "freedom" && !biz.freedom_api_enabled) {
      return NextResponse.json({ error: "Freedom Pay не подключён у этого магазина" }, { status: 400 });
    }

    const formattedPhone = rawPhone ? normalizeKzPhone(rawPhone) : "";
    let clientId: string | null = invoice.client_id || null;

    // Если клиент указал номер телефона — сохраняем/обновляем его в базе клиентов конкретного бизнеса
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
              total_spent: (existingClient.total_spent || 0) + Number(invoice.amount),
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
            total_spent: Number(invoice.amount),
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

    // Создаём или обновляем связанный заказ с order_code = INV-XXXX,
    // чтобы работали существующие API чеков Kaspi, Halyk/Freedom вебхуки и Telegram-уведомления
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
          client_phone: phoneForOrder,
          payment_method: paymentMethodLabel,
          payment_provider: provider,
        })
        .eq("id", existingOrder.id);
    } else {
      const { data: createdOrder, error: orderErr } = await admin
        .from("orders")
        .insert({
          order_code: invoice.code,
          business_id: invoice.business_id,
          client_id: clientId,
          client_name: "Оплата по счёту",
          client_phone: phoneForOrder,
          comment: invoice.comment || `Персональный счёт ${invoice.code}`,
          items: [
            {
              name: invoice.title,
              price: Number(invoice.amount),
              quantity: 1,
            },
          ],
          total_price: Number(invoice.amount),
          status: "new",
          source: "invoice",
          payment_method: paymentMethodLabel,
          payment_provider: provider,
          payment_status: "unpaid",
          delivery_method: "Счёт на оплату",
          delivery_fee: 0,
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
      })
      .eq("id", invoice.id);

    // Для Kaspi Pay сразу отправляем уведомление в Telegram о выставленном/открытом счёте (ожидает чек)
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
          clientName: "Оплата по счёту",
          clientPhone: phoneForOrder,
          paymentMethod: "Kaspi Pay",
          paymentStatusLabel: "ожидает чек",
          deliveryMethod: "Счёт на оплату",
          deliveryFee: 0,
          comment: invoice.comment || "",
          items: [{ name: invoice.title, price: Number(invoice.amount), quantity: 1 }],
          totalPrice: Number(invoice.amount),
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
      kaspiPayLink: provider === "kaspi" ? biz.kaspi_pay_link.trim() : "",
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Ошибка инициализации оплаты" },
      { status: 500 }
    );
  }
}
