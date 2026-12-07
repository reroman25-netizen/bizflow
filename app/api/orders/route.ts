import { NextRequest, NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import {
  notifyOwnerNewOrder,
  resolveOrderRecipientChatIds,
} from "@/lib/telegramNotify";
import { evaluateClientDelivery } from "@/lib/deliveryPricing";
import { calculateCashbackBreakdown, findOrMergeClientByPhone, getEffectiveBonusBalance, normalizeKzPhoneForCashback, redeemClientBonusForOrder } from "@/lib/cashback";
import { assignOwnCourierToOrder } from "@/lib/courierDispatch";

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
      return replayOrder(req, previous.order_id, businessId);
    }

    const productIds = items.map((i: { productId: string }) => i.productId);
    const [prodRes, bizRes, chanRes] = await Promise.all([
      admin
        .from("products")
        .select("id, name, price")
        .eq("business_id", businessId)
        .in("id", productIds),
      admin.from("businesses").select("name, halyk_api_enabled, freedom_api_enabled, delivery_enabled, delivery_api_enabled, delivery_pricing_mode, delivery_fixed_price, delivery_free_from, delivery_min_order, delivery_show_included_badge, cashback_enabled, cashback_percent, cashback_max_redeem_percent, cashback_expire_days, courier_dispatch_mode").eq("id", businessId).maybeSingle(),
      admin
        .from("business_channels")
        .select("owner_telegram_chat_id, telegram_order_recipients")
        .eq("business_id", businessId)
        .maybeSingle(),
    ]);

    const productMap = new Map(
      (prodRes.data || []).map((p: { id: string; name: string; price: number }) => [
        p.id,
        { name: p.name, price: p.price },
      ])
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

    if (verifiedItems.length === 0) {
      return NextResponse.json({ error: "Товары не найдены" }, { status: 400 });
    }

    const itemsSubtotal = verifiedItems.reduce((sum, i) => sum + i.price * i.quantity, 0);
    const orderCode = "ORD-" + Math.floor(1000 + Math.random() * 9000);
    const orderSource = String(source || "web");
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

    const existingClient = await findOrMergeClientByPhone({
      businessId,
      rawPhone: normalizedPhone,
      createIfMissing: false,
      readOnly: true,
    });

    const expireDays =
      bizRes.data?.cashback_expire_days && Number(bizRes.data.cashback_expire_days) > 0
        ? Number(bizRes.data.cashback_expire_days)
        : null;

    const clientAvailBonus = existingClient
      ? getEffectiveBonusBalance({
          bonusBalance: existingClient.bonus_balance,
          bonusExpiresAt: existingClient.bonus_expires_at,
          expireDays,
        })
      : 0;

    const wantsBonus =
      Boolean(useBonus) || Number(requestedBonusSpent || 0) > 0;

    const cbCalc = calculateCashbackBreakdown({
      orderSubtotalBeforeBonus: rawTotalBeforeBonus,
      clientAvailableBalance: clientAvailBonus,
      cashbackEnabled: Boolean(bizRes.data?.cashback_enabled),
      cashbackPercent: Number(bizRes.data?.cashback_percent ?? 5),
      maxRedeemPercent: Number(bizRes.data?.cashback_max_redeem_percent ?? 50),
      useBonus: wantsBonus,
      requestedBonusAmount:
        Number(requestedBonusSpent || 0) > 0
          ? Number(requestedBonusSpent)
          : undefined,
    });

    const totalPrice = cbCalc.payableAmount;

    const clientId = existingClient?.id ?? null;
    const { data: createdOrder, error: orderErr } = await admin.rpc("create_order_with_access", {
      p_business: businessId, p_session: session, p_request: requestId, p_fingerprint: fingerprint, p_buyer: buyer,
      p_order: {
        order_code: orderCode,
        client_id: clientId,
        client_name: String(clientName).trim(),
        client_phone: normalizedPhone,
        comment: String(comment || "").trim(),
        items: verifiedItems,
        total_price: totalPrice,
        bonus_spent: cbCalc.bonusSpent,
        bonus_earned: cbCalc.bonusEarned,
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
      return orderErr?.message === "Checkout request conflict"
        ? accessJson({ error: "Запрос оформления уже использован" }, 409)
        : accessJson({ error: "Не удалось создать заказ" }, 500);
    }
    if (!createdOrder.created) return replayOrder(req, createdOrder.id, businessId);

    let actualBonusSpent = 0;
    if (createdOrder.client_id && cbCalc.bonusSpent > 0 && createdOrder.id) {
      actualBonusSpent = await redeemClientBonusForOrder({
        businessId,
        clientId: createdOrder.client_id,
        orderId: createdOrder.id,
        orderCode,
        requestedBonusSpent: cbCalc.bonusSpent,
        expireDays,
      });
      if (actualBonusSpent !== cbCalc.bonusSpent) {
        const correctedTotal = Math.max(0, rawTotalBeforeBonus - actualBonusSpent);
        await admin
          .from("orders")
          .update({
            bonus_spent: actualBonusSpent,
            total_price: correctedTotal,
          })
          .eq("id", createdOrder.id);
      }
    }

    const requiresOnlinePayment =
      (paymentProvider === "halyk" && Boolean(bizRes.data?.halyk_api_enabled)) ||
      (paymentProvider === "freedom" && Boolean(bizRes.data?.freedom_api_enabled));

    // Вариант А: для Kaspi Pay отправим единое уведомление с фото чека и кнопкой подтверждения в /api/orders/receipt,
    // а для Halyk ePay / Freedom Pay — мгновенно после подтверждения от банка (вебхука).
    if (!requiresOnlinePayment && paymentProvider !== "kaspi") {
      const recipientChatIds = resolveOrderRecipientChatIds(
        chanRes.data?.owner_telegram_chat_id,
        chanRes.data?.telegram_order_recipients
      );

      if (recipientChatIds.length > 0) {
        await notifyOwnerNewOrder({
          chatIds: recipientChatIds,
          businessName: bizRes.data?.name || "TIYIN Space",
          orderId: createdOrder?.id || "",
          orderCode,
          source: orderSource,
          clientName: String(clientName).trim(),
          clientPhone: normalizedPhone,
          paymentMethod: finalPayment,
          deliveryMethod: finalDelivery,
          deliveryFee,
          deliveryAddress: cleanDeliveryAddress,
          hasYandexDelivery: Boolean(bizRes.data?.delivery_api_enabled),
          comment: String(comment || "").trim(),
          bonusSpent: actualBonusSpent,
          bonusEarned: cbCalc.bonusEarned,
          items: verifiedItems,
          totalPrice: Math.max(0, rawTotalBeforeBonus - actualBonusSpent),
        });
      }

      if (createdOrder?.id) {
        await admin
          .from("orders")
          .update({ notified_at: new Date().toISOString() })
          .eq("id", createdOrder.id);
      }
    }

    if (
      createdOrder?.id &&
      finalDelivery === "Доставка курьером" &&
      bizRes.data?.courier_dispatch_mode === "auto"
    ) {
      await assignOwnCourierToOrder({
        businessId,
        orderId: createdOrder.id,
        autoPick: true,
      }).catch(() => {});
    }

    return accessJson({
      ok: true,
      orderId: createdOrder?.id || "",
      orderCode,
      totalPrice: Math.max(0, rawTotalBeforeBonus - actualBonusSpent),
      deliveryFee,
      requiresOnlinePayment,
      paymentProvider,
    });
  } catch {
    return NextResponse.json(
      { error: "Ошибка сервера" },
      { status: 500 }
    );
  }
}

async function replayOrder(req: NextRequest, id: string, business: string) {
  if (!(await accessOrders(req, business, "track", id)).length) return accessJson({ ok: false }, 404);
  const admin = getSupabaseAdmin();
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
