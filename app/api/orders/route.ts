import { NextRequest, NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { resolveOrderRecipientChatIds } from "@/lib/telegramNotify";
import { evaluateClientDelivery } from "@/lib/deliveryPricing";
import { ownsBonusAccount, buyerWallet, normalizeKzPhoneForCashback } from "@/lib/cashback";

import { accessOrders, accessJson, activeSession, hashAccess, resolveOrderBusiness, sameOrigin, uuid, verifiedOrderBuyer } from "@/lib/orderAccess";

export const dynamic = "force-dynamic";

function isValidKzPhone(raw: string): boolean {
  const digits = String(raw || "").replace(/\D/g, "");
  return digits.length === 11 && (digits.startsWith("77") || digits.startsWith("87"));
}

function detectProvider(paymentMethod: string): string {
  const low = paymentMethod.toLowerCase();
  if (low.includes("kaspi")) return "kaspi";
  if (low.includes("halyk")) return "halyk";
  if (low.includes("freedom")) return "freedom";
  return "cash";
}

export async function POST(req: NextRequest) {
  if (!sameOrigin(req)) return accessJson({ ok: false }, 403);
  try {
    const body = await req.json();
    const {
      businessId,
      slug,
      requestId,
      clientName,
      clientPhone,
      comment,
      items,
      source,
      paymentMethod,
      deliveryMethod,
      deliveryAddress,
      termsAccepted,
      useBonus,
      bonusSpent: requestedBonusSpent,
    } = body;

    if (
      !businessId ||
      !clientName ||
      !clientPhone ||
      !Array.isArray(items) ||
      items.length === 0
    ) {
      return NextResponse.json({ error: "Заполните все поля заказа" }, { status: 400 });
    }

    const finalPayment = String(paymentMethod || "Согласуем с менеджером");
    const paymentProvider = detectProvider(finalPayment);
    const normalizedPhone = normalizeKzPhoneForCashback(String(clientPhone).trim());

    if (paymentProvider === "kaspi" && !isValidKzPhone(normalizedPhone)) {
      return NextResponse.json(
        {
          error:
            "Для оплаты через Kaspi Pay введите корректный номер телефона Казахстана (+7 7XX XXX XX XX).",
        },
        { status: 400 }
      );
    }

    const business = await resolveOrderBusiness(slug, businessId);
    if (!business || typeof requestId !== "string" || !uuid.test(requestId)) return accessJson({ ok: false }, 400);
    const [session, buyer] = await Promise.all([activeSession(req, business.id), verifiedOrderBuyer(req)]);
    if (!session) return accessJson({ error: "Сессия оформления истекла" }, 403);
    const fingerprint = hashAccess(JSON.stringify(body));
    const admin = getSupabaseAdmin();
    const { data: previous, error: previousError } = await admin.from("order_checkout_requests")
      .select("order_id,fingerprint").eq("business_id", businessId).eq("session_hash", session)
      .eq("request_id", requestId).maybeSingle();
    if (previousError) throw previousError;
    if (previous) {
      if (previous.fingerprint !== fingerprint) return accessJson({ error: "Запрос оформления уже использован" }, 409);
      return await replayOrder(req, previous.order_id, businessId, session, requestId);
    }

    const productIds = items.map(
      (i: { productId?: unknown } | null) => i?.productId,
    );
    if (productIds.some((id) => typeof id !== "string" || !uuid.test(id)))
      return accessJson({ error: "Проверьте позиции заказа" }, 400);
    const requiresPwa = await admin.rpc("tiyin_catalog_requires_pwa", {
      p_business: business.id,
      p_products: productIds,
    });
    if (requiresPwa.error) throw requiresPwa.error;
    if (requiresPwa.data === true)
      return accessJson(
        {
          error: "Выберите вариант товара на PWA-витрине и оформите заказ там.",
        },
        409,
      );
    const [prodRes, bizRes, chanRes] = await Promise.all([
      admin
        .from("products")
        .select("id, name, price")
        .eq("business_id", business.id)
        .eq("is_available", true)
        .in("id", productIds),
      admin
        .from("businesses")
        .select(
          "name, halyk_api_enabled, freedom_api_enabled, delivery_enabled, delivery_api_enabled, delivery_pricing_mode, delivery_fixed_price, delivery_free_from, delivery_min_order, delivery_show_included_badge, cashback_enabled, cashback_percent, cashback_max_redeem_percent, cashback_expire_days, courier_dispatch_mode",
        )
        .eq("id", businessId)
        .maybeSingle(),
      admin
        .from("business_channels")
        .select("owner_telegram_chat_id, telegram_order_recipients")
        .eq("business_id", businessId)
        .maybeSingle(),
    ]);

    if (prodRes.error) throw prodRes.error;
    const productMap = new Map(
      (prodRes.data || []).map(
        (p: { id: string; name: string; price: number }) => [
          p.id,
          { name: p.name, price: p.price },
        ],
      ),
    );

    const verifiedItems = items
      .map((i: { productId: string; quantity: number }) => {
        const found = productMap.get(i.productId);
        if (!found) return null;
        const qty = Math.max(1, Number(i.quantity) || 1);
        return {
          productId: i.productId,
          name: found.name,
          price: found.price,
          quantity: qty,
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);

    if (verifiedItems.length !== items.length) {
      return NextResponse.json({ error: "Товары не найдены" }, { status: 400 });
    }

    const itemsSubtotal = verifiedItems.reduce((sum, i) => sum + i.price * i.quantity, 0);
    const orderCode = "ORD-" + Math.floor(1000 + Math.random() * 9000);
    const orderSource = source === "invoice" ? "web" : String(source || "web");
    const finalDelivery = String(deliveryMethod || "Самовывоз / Уточнить");
    const cleanDeliveryAddress = String(deliveryAddress || "").trim();

    let deliveryFee = 0;
    if (finalDelivery === "Доставка курьером" && bizRes.data?.delivery_enabled) {
      const evalDeliv = evaluateClientDelivery(bizRes.data, itemsSubtotal);
      if (evalDeliv.minOrderNotMet && evalDeliv.minOrderAmount) {
        return NextResponse.json(
          {
            error: `Доставка курьером доступна при заказе от ${evalDeliv.minOrderAmount} ₸.`,
          },
          { status: 400 }
        );
      }
      deliveryFee = evalDeliv.fee;
    }

    const rawTotalBeforeBonus = itemsSubtotal + deliveryFee;

    const existingClient = await buyerWallet(businessId,buyer);

    const requested = Number(requestedBonusSpent || 0);
    const wantsBonus = Boolean(useBonus) || requested > 0;
    if (wantsBonus && !await ownsBonusAccount(businessId,existingClient?.id,buyer)) {
      return accessJson({error:"Для списания войдите в аккаунт владельца бонусов."},403);
    }
    const requiresOnlinePayment =
      (paymentProvider === "halyk" && Boolean(bizRes.data?.halyk_api_enabled)) ||
      (paymentProvider === "freedom" && Boolean(bizRes.data?.freedom_api_enabled));
    const recipients = !requiresOnlinePayment && paymentProvider !== "kaspi"
      ? resolveOrderRecipientChatIds(chanRes.data?.owner_telegram_chat_id, chanRes.data?.telegram_order_recipients)
      : [];

    const { data: createdOrder, error: orderErr } = await admin.rpc("create_order_with_access", {
      p_business: businessId, p_session: session, p_request: requestId, p_fingerprint: fingerprint, p_buyer: buyer,
      p_order: {
        order_code: orderCode,
        client_id: existingClient?.id ?? null,
        client_name: String(clientName).trim(),
        client_phone: normalizedPhone,
        comment: String(comment || "").trim(),
        items: verifiedItems,
        total_price: Math.max(0, Math.round(rawTotalBeforeBonus)),
        wallet_scope: "buyer-v1",
        checkout_use_bonus: wantsBonus,
        checkout_requested_bonus: Number.isFinite(requested) ? requested : 0,
        checkout_telegram_recipients: recipients,
        checkout_requires_online: requiresOnlinePayment,
        checkout_auto_assign: finalDelivery === "Доставка курьером" &&
          bizRes.data?.courier_dispatch_mode === "auto",
        source: orderSource,
        payment_method: finalPayment,
        payment_provider: paymentProvider,
        delivery_method: finalDelivery,
        delivery_fee: deliveryFee,
        delivery_address: cleanDeliveryAddress,
        terms_accepted_at: termsAccepted ? new Date().toISOString() : null,
      },
    }).single<{ id: string; created: boolean; client_id: string | null }>();

    if (orderErr || !createdOrder) {
      if (orderErr?.code === "42501") return accessJson({error:"Не подтверждено право на списание."},403);
      return orderErr?.message === "Checkout request conflict"
        ? accessJson({ error: "Запрос оформления уже использован" }, 409)
        : accessJson({ error: "Не удалось создать заказ" }, 500);
    }
    return await replayOrder(req, createdOrder.id, businessId, session, requestId);
  } catch {
    return NextResponse.json(
      { error: "Ошибка сервера" },
      { status: 500 }
    );
  }
}

async function replayOrder(req: NextRequest, id: string, business: string, session: string, requestId: string) {
  if (!(await accessOrders(req, business, "track", id)).length) return accessJson({ ok: false }, 404);
  const admin = getSupabaseAdmin();
  const { data: checkout, error: checkoutError } = await admin.from("order_checkout_requests")
    .select("checkout_response").eq("business_id", business).eq("session_hash", session)
    .eq("order_id", id).eq("request_id", requestId).single();
  if (checkoutError) return accessJson({ ok: false }, 500);
  if (checkout.checkout_response) return accessJson(checkout.checkout_response);
  // Checkouts created before the outbox migration have no stored response snapshot.
  const [orderResult, businessResult] = await Promise.all([
    admin.from("orders").select("id,order_code,total_price,delivery_fee,payment_provider")
      .eq("business_id", business).eq("id", id).single(),
    admin.from("businesses").select("halyk_api_enabled,freedom_api_enabled").eq("id", business).single(),
  ]);
  if (orderResult.error || businessResult.error) return accessJson({ ok: false }, 500);
  const order = orderResult.data;
  return accessJson({
    ok: true, orderId: order.id, orderCode: order.order_code,
    totalPrice: order.total_price, deliveryFee: order.delivery_fee, paymentProvider: order.payment_provider,
    requiresOnlinePayment: (order.payment_provider === "halyk" && !!businessResult.data.halyk_api_enabled)
      || (order.payment_provider === "freedom" && !!businessResult.data.freedom_api_enabled),
  });
}
