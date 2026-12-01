import { NextRequest, NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";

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

export async function POST(req: NextRequest) {
  try {
    const owned = await getOwnedBusiness(req);
    if (!owned) {
      return NextResponse.json({ error: "Требуется авторизация" }, { status: 401 });
    }

    const body = await req.json();
    const title = String(body?.title || "").trim().slice(0, 140);
    const comment = String(body?.comment || "").trim().slice(0, 300);
    const amount = Math.round(Number(body?.amount || 0));

    if (!title) {
      return NextResponse.json(
        { error: "Укажите назначение счёта (например: Замена масла или Предоплата)" },
        { status: 400 }
      );
    }

    if (!Number.isFinite(amount) || amount < 100) {
      return NextResponse.json(
        { error: "Укажите корректную сумму от 100 ₸" },
        { status: 400 }
      );
    }

    const { admin, business } = owned;
    const deliveryEnabled =
      typeof body?.deliveryEnabled === "boolean"
        ? body.deliveryEnabled
        : Boolean(business.invoice_delivery_enabled);

    let created = null;
    let lastError = null;

    for (let attempt = 0; attempt < 5; attempt++) {
      const code = "INV-" + Math.floor(1000 + Math.random() * 9000);
      const { data, error } = await admin
        .from("business_invoices")
        .insert({
          business_id: business.id,
          code,
          title,
          amount,
          comment,
          delivery_enabled: deliveryEnabled,
          payment_status: "unpaid",
        })
        .select("*")
        .single();

      if (!error && data) {
        created = data;
        break;
      }
      lastError = error;
    }

    if (!created) {
      return NextResponse.json(
        { error: lastError?.message || "Не удалось создать счёт" },
        { status: 500 }
      );
    }

    const { data: createdOrder } = await admin
      .from("orders")
      .insert({
        order_code: created.code,
        business_id: business.id,
        client_name: "Счёт на оплату",
        client_phone: "Ожидает клиента",
        comment: comment || `Счёт ${created.code}`,
        items: [
          {
            name: title,
            price: amount,
            quantity: 1,
          },
        ],
        total_price: amount,
        status: "new",
        source: "invoice",
        payment_method: "Счёт по ссылке",
        payment_provider: "",
        payment_status: "unpaid",
        delivery_method: deliveryEnabled ? "Уточняется в счёте" : "Счёт на оплату",
        delivery_fee: 0,
        delivery_address: "",
      })
      .select("id")
      .single();

    if (createdOrder?.id) {
      await admin
        .from("business_invoices")
        .update({ order_id: createdOrder.id })
        .eq("id", created.id);
      created.order_id = createdOrder.id;
    }

    return NextResponse.json({ ok: true, invoice: created });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Ошибка создания счёта" },
      { status: 500 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const owned = await getOwnedBusiness(req);
    if (!owned) {
      return NextResponse.json({ error: "Требуется авторизация" }, { status: 401 });
    }

    const code = String(req.nextUrl.searchParams.get("code") || "").trim().toUpperCase();
    const id = String(req.nextUrl.searchParams.get("id") || "").trim();

    if (!code && !id) {
      return NextResponse.json({ error: "Не указан счёт" }, { status: 400 });
    }

    const { admin, business } = owned;

    if (code) {
      await admin
        .from("business_invoices")
        .delete()
        .eq("code", code)
        .eq("business_id", business.id);

      await admin
        .from("orders")
        .delete()
        .eq("order_code", code)
        .eq("business_id", business.id)
        .neq("payment_status", "paid");
    } else if (id) {
      const { data: inv } = await admin
        .from("business_invoices")
        .select("code")
        .eq("id", id)
        .eq("business_id", business.id)
        .maybeSingle();

      await admin
        .from("business_invoices")
        .delete()
        .eq("id", id)
        .eq("business_id", business.id);

      if (inv?.code) {
        await admin
          .from("orders")
          .delete()
          .eq("order_code", inv.code)
          .eq("business_id", business.id)
          .neq("payment_status", "paid");
      }
    }

    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Ошибка удаления счёта" },
      { status: 500 }
    );
  }
}
