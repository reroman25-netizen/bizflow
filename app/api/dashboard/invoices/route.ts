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
    .select("id, slug, name")
    .eq("owner_id", userRes.user.id)
    .maybeSingle();

  if (!biz) return null;
  return { admin, business: biz };
}

export async function GET(req: NextRequest) {
  try {
    const owned = await getOwnedBusiness(req);
    if (!owned) {
      return NextResponse.json({ error: "Требуется авторизация" }, { status: 401 });
    }

    const { admin, business } = owned;
    const { data: invoices, error } = await admin
      .from("business_invoices")
      .select("*")
      .eq("business_id", business.id)
      .order("created_at", { ascending: false })
      .limit(100);

    if (error) {
      return NextResponse.json({
        ok: true,
        needsMigration: true,
        invoices: [],
      });
    }

    const list = Array.isArray(invoices) ? invoices : [];
    const codes = list.map((inv) => inv.code).filter(Boolean);

    if (codes.length > 0) {
      const { data: linkedOrders } = await admin
        .from("orders")
        .select("id, order_code, payment_status, receipt_url, payment_provider, client_phone")
        .eq("business_id", business.id)
        .in("order_code", codes);

      if (Array.isArray(linkedOrders) && linkedOrders.length > 0) {
        const ordMap = new Map(linkedOrders.map((o) => [o.order_code, o]));
        for (const inv of list) {
          const ord = ordMap.get(inv.code);
          if (!ord) continue;
          const nextStatus = ord.payment_status || inv.payment_status;
          const nextReceipt = ord.receipt_url || inv.receipt_url || "";
          const nextProvider = ord.payment_provider || inv.payment_provider || "";
          const nextPhone =
            ord.client_phone && ord.client_phone !== "Не указан"
              ? ord.client_phone
              : inv.client_phone || "";

          if (
            nextStatus !== inv.payment_status ||
            nextReceipt !== (inv.receipt_url || "") ||
            nextProvider !== (inv.payment_provider || "") ||
            nextPhone !== (inv.client_phone || "")
          ) {
            inv.payment_status = nextStatus;
            inv.receipt_url = nextReceipt;
            inv.payment_provider = nextProvider;
            inv.client_phone = nextPhone;
            if (nextStatus === "paid" && !inv.paid_at) {
              inv.paid_at = new Date().toISOString();
            }
            await admin
              .from("business_invoices")
              .update({
                order_id: ord.id,
                payment_status: nextStatus,
                receipt_url: nextReceipt,
                payment_provider: nextProvider,
                client_phone: nextPhone,
                paid_at: inv.paid_at || null,
              })
              .eq("id", inv.id)
              .eq("business_id", business.id);
          }
        }
      }
    }

    return NextResponse.json({ ok: true, invoices: list });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Ошибка загрузки счетов" },
      { status: 500 }
    );
  }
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

    const id = String(req.nextUrl.searchParams.get("id") || "").trim();
    if (!id) {
      return NextResponse.json({ error: "Не указан счёт" }, { status: 400 });
    }

    const { admin, business } = owned;
    const { error } = await admin
      .from("business_invoices")
      .delete()
      .eq("id", id)
      .eq("business_id", business.id);

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Ошибка удаления счёта" },
      { status: 500 }
    );
  }
}
