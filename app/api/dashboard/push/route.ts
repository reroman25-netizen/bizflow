import { NextRequest, NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { getOrCreateVapidKeys, sendPushToBusiness } from "@/lib/webPush";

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
    .select("id, name")
    .eq("owner_id", userRes.user.id)
    .maybeSingle();

  if (!biz) return null;
  return { admin, business: biz, userId: userRes.user.id };
}

export async function GET(req: NextRequest) {
  try {
    const owned = await getOwnedBusiness(req);
    if (!owned) {
      return NextResponse.json({ error: "Требуется авторизация" }, { status: 401 });
    }

    const vapid = await getOrCreateVapidKeys();
    const { admin, business } = owned;

    const { data: subs, error } = await admin
      .from("push_subscriptions")
      .select("id, device_label, endpoint, created_at, last_used_at")
      .eq("business_id", business.id)
      .order("created_at", { ascending: false });

    if (error) {
      return NextResponse.json({
        ok: true,
        needsMigration: true,
        publicKey: vapid.publicKey,
        subscriptions: [],
      });
    }

    return NextResponse.json({
      ok: true,
      publicKey: vapid.publicKey,
      subscriptions: Array.isArray(subs) ? subs : [],
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Ошибка загрузки push-настроек" },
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
    const subscription = body?.subscription;
    const endpoint = String(subscription?.endpoint || "").trim();
    const p256dh = String(subscription?.keys?.p256dh || "").trim();
    const auth = String(subscription?.keys?.auth || "").trim();
    const deviceLabel = String(body?.deviceLabel || "Устройство").trim().slice(0, 80);

    if (!endpoint || !p256dh || !auth) {
      return NextResponse.json(
        { error: "Некорректные данные подписки браузера" },
        { status: 400 }
      );
    }

    const { admin, business, userId } = owned;
    const { data, error } = await admin
      .from("push_subscriptions")
      .upsert(
        {
          business_id: business.id,
          user_id: userId,
          device_label: deviceLabel || "Устройство",
          endpoint,
          p256dh,
          auth,
          last_used_at: new Date().toISOString(),
        },
        { onConflict: "endpoint" }
      )
      .select("id, device_label, endpoint, created_at, last_used_at")
      .single();

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    return NextResponse.json({ ok: true, subscription: data });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Ошибка сохранения подписки" },
      { status: 500 }
    );
  }
}

export async function PUT(req: NextRequest) {
  try {
    const owned = await getOwnedBusiness(req);
    if (!owned) {
      return NextResponse.json({ error: "Требуется авторизация" }, { status: 401 });
    }

    const { business } = owned;
    const result = await sendPushToBusiness(business.id, {
      title: `🔔 ${business.name} — TIYIN OS`,
      body: "Пуш-уведомления со звуком работают! Новые заказы, счета и чеки будут приходить сюда.",
      url: "/dashboard?tab=orders",
      tag: `tiyin-test-${Date.now()}`,
    });

    if (result.total === 0) {
      return NextResponse.json(
        { error: "Нет подключённых устройств. Сначала нажмите «Включить на этом устройстве»." },
        { status: 400 }
      );
    }

    if (result.sentCount === 0) {
      return NextResponse.json(
        { error: "Не удалось доставить пуш — возможно, подписка устарела. Переподключите устройство." },
        { status: 400 }
      );
    }

    return NextResponse.json({ ok: true, sentCount: result.sentCount });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Ошибка отправки пуша" },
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
    const endpoint = String(req.nextUrl.searchParams.get("endpoint") || "").trim();
    const { admin, business } = owned;

    if (id) {
      await admin
        .from("push_subscriptions")
        .delete()
        .eq("id", id)
        .eq("business_id", business.id);
    } else if (endpoint) {
      await admin
        .from("push_subscriptions")
        .delete()
        .eq("endpoint", endpoint)
        .eq("business_id", business.id);
    }

    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Ошибка удаления устройства" },
      { status: 500 }
    );
  }
}
