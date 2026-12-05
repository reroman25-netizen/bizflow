import { NextRequest, NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";

export const dynamic = "force-dynamic";

type AnyRecord = Record<string, unknown>;

function toStr(v: unknown, fallback = ""): string {
  return typeof v === "string" ? v.trim() : v != null ? String(v).trim() : fallback;
}

function toNum(v: unknown, fallback = 0): number {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string" && v.trim() !== "") {
    const n = Number(v);
    if (Number.isFinite(n)) return n;
  }
  return fallback;
}

function isMissingTableError(err: unknown): boolean {
  const msg = String((err as { message?: string })?.message || err || "").toLowerCase();
  return (
    msg.includes("does not exist") ||
    msg.includes("relation") ||
    msg.includes("schema cache") ||
    msg.includes("tiyin_chat_")
  );
}

async function isBusinessAiEnabled(
  admin: ReturnType<typeof getSupabaseAdmin>,
  businessId: string,
  bizRow?: AnyRecord | null
): Promise<boolean> {
  if (!businessId) return false;
  try {
    const { data: aiRow } = await admin
      .from("ai_settings")
      .select("ai_enabled")
      .eq("business_id", businessId)
      .maybeSingle();
    if (aiRow && typeof aiRow.ai_enabled === "boolean") {
      return aiRow.ai_enabled;
    }
  } catch {
    // ignore
  }
  if (bizRow && typeof bizRow.ai_enabled === "boolean") {
    return bizRow.ai_enabled;
  }
  try {
    const { data: biz } = await admin
      .from("businesses")
      .select("ai_enabled")
      .eq("id", businessId)
      .maybeSingle();
    if (biz && typeof biz.ai_enabled === "boolean") {
      return biz.ai_enabled;
    }
  } catch {
    // ignore
  }
  return false;
}

async function resolveAuthBusiness(req: NextRequest) {
  const authHeader = req.headers.get("authorization") || "";
  const token = authHeader.replace(/^Bearer\s+/i, "").trim();
  if (!token) return null;

  const admin = getSupabaseAdmin();
  const { data: userRes, error: userErr } = await admin.auth.getUser(token);
  if (userErr || !userRes?.user) return null;

  const { data: biz } = await admin
    .from("businesses")
    .select("*")
    .eq("owner_id", userRes.user.id)
    .maybeSingle();

  if (!biz) return null;
  return { user: userRes.user, business: biz as AnyRecord };
}

async function ensureSupportThread(
  admin: ReturnType<typeof getSupabaseAdmin>,
  businessId: string
): Promise<AnyRecord | null> {
  const supportSessionId = `support-${businessId}`;
  const { data: existing, error: selErr } = await admin
    .from("tiyin_chat_threads")
    .select("*")
    .eq("business_id", businessId)
    .eq("session_id", supportSessionId)
    .maybeSingle();

  if (selErr) {
    if (isMissingTableError(selErr)) return null;
  }
  if (existing) {
    if (!existing.is_pinned) {
      await admin
        .from("tiyin_chat_threads")
        .update({ is_pinned: true, source: "support" })
        .eq("id", String(existing.id));
    }
    return existing as AnyRecord;
  }

  const welcomeText =
    "Здравствуйте! Это официальная поддержка TIYIN OS. Напишите сюда любой вопрос по настройке витрины, оплат Kaspi/Halyk, доставке или ИИ-ассистенту.";
  const nowIso = new Date().toISOString();

  const { data: inserted, error: insErr } = await admin
    .from("tiyin_chat_threads")
    .insert({
      business_id: businessId,
      session_id: supportSessionId,
      source: "support",
      client_name: "Поддержка TIYIN",
      client_phone: "@tiyinkz",
      ai_paused: true,
      is_pinned: true,
      unread_business_count: 0,
      unread_client_count: 0,
      last_message_text: welcomeText,
      last_message_at: nowIso,
    })
    .select("*")
    .single();

  if (insErr || !inserted) return null;

  await admin.from("tiyin_chat_messages").insert({
    thread_id: String(inserted.id),
    business_id: businessId,
    sender_role: "support",
    sender_name: "Поддержка TIYIN",
    body: welcomeText,
    created_at: nowIso,
  });

  return inserted as AnyRecord;
}

async function notifySupportTelegram(text: string) {
  const botToken =
    process.env.TELEGRAM_AUTH_BOT_TOKEN ||
    process.env.TELEGRAM_BOT_TOKEN ||
    process.env.TELEGRAM_NOTIFY_BOT_TOKEN ||
    "";
  const supportChatId =
    process.env.TELEGRAM_SUPPORT_CHAT_ID ||
    process.env.ADMIN_TELEGRAM_CHAT_ID ||
    "";
  if (!botToken || !supportChatId) return;
  try {
    await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chat_id: supportChatId,
        text,
      }),
    });
  } catch {
    // ignore
  }
}

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const admin = getSupabaseAdmin();

    const businessIdParam = toStr(searchParams.get("businessId"));
    const sessionIdParam = toStr(searchParams.get("sessionId"));

    if (businessIdParam && sessionIdParam) {
      const markRead = searchParams.get("markRead") === "1";

      const { data: thread, error: thErr } = await admin
        .from("tiyin_chat_threads")
        .select("*")
        .eq("business_id", businessIdParam)
        .eq("session_id", sessionIdParam)
        .maybeSingle();

      if (thErr && isMissingTableError(thErr)) {
        return NextResponse.json({
          ok: true,
          needsSetup: true,
          thread: null,
          messages: [],
          unreadCount: 0,
        });
      }

      const aiEnabledSf = await isBusinessAiEnabled(admin, businessIdParam);
      if (!thread) {
        return NextResponse.json({
          ok: true,
          aiEnabled: aiEnabledSf,
          thread: null,
          messages: [],
          unreadCount: 0,
        });
      }

      if (markRead && Number(thread.unread_client_count || 0) > 0) {
        await admin
          .from("tiyin_chat_threads")
          .update({ unread_client_count: 0 })
          .eq("id", String(thread.id));
      }

      const { data: msgs } = await admin
        .from("tiyin_chat_messages")
        .select("*")
        .eq("thread_id", String(thread.id))
        .order("created_at", { ascending: true })
        .limit(150);

      return NextResponse.json({
        ok: true,
        aiEnabled: aiEnabledSf,
        thread,
        messages: Array.isArray(msgs) ? msgs : [],
        unreadCount: markRead ? 0 : Number(thread.unread_client_count || 0),
      });
    }

    const auth = await resolveAuthBusiness(req);
    if (!auth) {
      return NextResponse.json({ ok: false, error: "Требуется авторизация" }, { status: 401 });
    }

    const bizId = String(auth.business.id);
    const supportThread = await ensureSupportThread(admin, bizId);

    const { data: threads, error: listErr } = await admin
      .from("tiyin_chat_threads")
      .select("*")
      .eq("business_id", bizId)
      .order("is_pinned", { ascending: false })
      .order("last_message_at", { ascending: false })
      .limit(100);

    if (listErr && isMissingTableError(listErr)) {
      return NextResponse.json({
        ok: true,
        needsSetup: true,
        threads: [],
        messages: [],
        totalUnread: 0,
      });
    }

    const threadList = Array.isArray(threads) ? threads : [];
    const totalUnread = threadList.reduce(
      (sum, t) => sum + Number((t as AnyRecord).unread_business_count || 0),
      0
    );

    const activeThreadId = toStr(searchParams.get("threadId"));
    let messages: AnyRecord[] = [];

    if (activeThreadId) {
      const target = threadList.find((t) => String((t as AnyRecord).id) === activeThreadId);
      if (target) {
        if (Number((target as AnyRecord).unread_business_count || 0) > 0) {
          await admin
            .from("tiyin_chat_threads")
            .update({ unread_business_count: 0 })
            .eq("id", activeThreadId);
        }
        const { data: msgRows } = await admin
          .from("tiyin_chat_messages")
          .select("*")
          .eq("thread_id", activeThreadId)
          .order("created_at", { ascending: true })
          .limit(200);
        messages = Array.isArray(msgRows) ? (msgRows as AnyRecord[]) : [];
      }
    }

    const aiEnabledBiz = await isBusinessAiEnabled(admin, bizId, auth.business);
    return NextResponse.json({
      ok: true,
      aiEnabled: aiEnabledBiz,
      supportThreadId: supportThread ? String(supportThread.id) : null,
      threads: threadList,
      messages,
      totalUnread,
    });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Ошибка загрузки чатов" },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as AnyRecord;
    const action = toStr(body.action);
    const admin = getSupabaseAdmin();

    if (action === "client_send") {
      const businessId = toStr(body.businessId);
      const sessionId = toStr(body.sessionId);
      const text = toStr(body.message);
      const clientName = toStr(body.clientName);
      const clientPhone = toStr(body.clientPhone);
      const prod = (body.productContext || null) as AnyRecord | null;

      if (!businessId || !sessionId || !text) {
        return NextResponse.json(
          { ok: false, error: "Не переданы обязательные поля сообщения" },
          { status: 400 }
        );
      }

      const { data: existing, error: findErr } = await admin
        .from("tiyin_chat_threads")
        .select("*")
        .eq("business_id", businessId)
        .eq("session_id", sessionId)
        .maybeSingle();

      if (findErr && isMissingTableError(findErr)) {
        return NextResponse.json({ ok: true, needsSetup: true, aiPaused: false });
      }

      const nowIso = new Date().toISOString();
      const prodId = toStr(prod?.id);
      const prodName = toStr(prod?.name);
      const prodPrice = toNum(prod?.price, 0);
      const prodImage = toStr(prod?.image_url || prod?.image);

      let thread = existing as AnyRecord | null;

      if (!thread) {
        const displayName =
          clientName ||
          (clientPhone ? `Клиент ${clientPhone}` : `Гость #${sessionId.slice(-4).toUpperCase()}`);

        const { data: created, error: crErr } = await admin
          .from("tiyin_chat_threads")
          .insert({
            business_id: businessId,
            session_id: sessionId,
            source: "storefront",
            client_name: displayName,
            client_phone: clientPhone,
            product_id: prodId,
            product_name: prodName,
            product_price: prodPrice,
            product_image: prodImage,
            ai_paused: !(await isBusinessAiEnabled(admin, businessId)),
            is_pinned: false,
            unread_business_count: 1,
            unread_client_count: 0,
            last_message_text: prodName ? `[${prodName}] ${text}` : text,
            last_message_at: nowIso,
          })
          .select("*")
          .single();

        if (crErr || !created) {
          return NextResponse.json(
            { ok: false, error: crErr?.message || "Не удалось создать диалог" },
            { status: 500 }
          );
        }
        thread = created as AnyRecord;
      } else {
        const patch: AnyRecord = {
          unread_business_count: Number(thread.unread_business_count || 0) + 1,
          last_message_text: prodName ? `[${prodName}] ${text}` : text,
          last_message_at: nowIso,
        };
        if (clientName && String(thread.client_name || "").startsWith("Гость")) {
          patch.client_name = clientName;
        }
        if (clientPhone && !thread.client_phone) {
          patch.client_phone = clientPhone;
        }
        if (prodName) {
          patch.product_id = prodId;
          patch.product_name = prodName;
          patch.product_price = prodPrice;
          patch.product_image = prodImage;
        }

        const { data: updated } = await admin
          .from("tiyin_chat_threads")
          .update(patch)
          .eq("id", String(thread.id))
          .select("*")
          .single();
        if (updated) thread = updated as AnyRecord;
      }

      const { data: msgRow } = await admin
        .from("tiyin_chat_messages")
        .insert({
          thread_id: String(thread.id),
          business_id: businessId,
          sender_role: "client",
          sender_name: toStr(thread.client_name, "Клиент"),
          body: text,
          product_id: prodId,
          product_name: prodName,
          product_price: prodPrice,
          product_image: prodImage,
          created_at: nowIso,
        })
        .select("*")
        .single();

      const aiEnabledNow = await isBusinessAiEnabled(admin, businessId);
      return NextResponse.json({
        ok: true,
        thread,
        message: msgRow,
        aiEnabled: aiEnabledNow,
        aiPaused: !aiEnabledNow || Boolean(thread.ai_paused),
      });
    }

    if (action === "ai_reply") {
      const businessId = toStr(body.businessId);
      const sessionId = toStr(body.sessionId);
      const text = toStr(body.message);
      if (!businessId || !sessionId || !text) {
        return NextResponse.json({ ok: true });
      }

      const { data: thread } = await admin
        .from("tiyin_chat_threads")
        .select("*")
        .eq("business_id", businessId)
        .eq("session_id", sessionId)
        .maybeSingle();

      const aiEnabledCheck = await isBusinessAiEnabled(admin, businessId);
      if (!aiEnabledCheck || !thread || thread.ai_paused) {
        return NextResponse.json({ ok: true, skipped: true });
      }

      const nowIso = new Date().toISOString();
      const { data: msgRow } = await admin
        .from("tiyin_chat_messages")
        .insert({
          thread_id: String(thread.id),
          business_id: businessId,
          sender_role: "ai",
          sender_name: "TIYIN AI",
          body: text,
          created_at: nowIso,
        })
        .select("*")
        .single();

      await admin
        .from("tiyin_chat_threads")
        .update({
          last_message_text: text,
          last_message_at: nowIso,
        })
        .eq("id", String(thread.id));

      return NextResponse.json({ ok: true, message: msgRow });
    }

    const auth = await resolveAuthBusiness(req);
    if (!auth) {
      return NextResponse.json({ ok: false, error: "Требуется авторизация" }, { status: 401 });
    }
    const bizId = String(auth.business.id);
    const bizName = toStr(auth.business.name, "Магазин");

    if (action === "business_reply") {
      const threadId = toStr(body.threadId);
      const text = toStr(body.message);
      if (!threadId || !text) {
        return NextResponse.json({ ok: false, error: "Введите сообщение" }, { status: 400 });
      }

      const { data: thread } = await admin
        .from("tiyin_chat_threads")
        .select("*")
        .eq("id", threadId)
        .eq("business_id", bizId)
        .maybeSingle();

      if (!thread) {
        return NextResponse.json({ ok: false, error: "Диалог не найден" }, { status: 404 });
      }

      const nowIso = new Date().toISOString();
      const { data: msgRow, error: msgErr } = await admin
        .from("tiyin_chat_messages")
        .insert({
          thread_id: threadId,
          business_id: bizId,
          sender_role: "business",
          sender_name: bizName,
          body: text,
          created_at: nowIso,
        })
        .select("*")
        .single();

      if (msgErr) {
        return NextResponse.json({ ok: false, error: msgErr.message }, { status: 500 });
      }

      await admin
        .from("tiyin_chat_threads")
        .update({
          ai_paused: true,
          unread_business_count: 0,
          unread_client_count: Number(thread.unread_client_count || 0) + 1,
          last_message_text: text,
          last_message_at: nowIso,
        })
        .eq("id", threadId);

      if (thread.source === "support") {
        await notifySupportTelegram(
          `📩 Обращение в поддержку TIYIN\nМагазин: ${bizName} (/${toStr(
            auth.business.slug
          )})\nСообщение: ${text}`
        );
      }

      return NextResponse.json({ ok: true, message: msgRow });
    }

    if (action === "toggle_ai") {
      const aiEnabledCheck = await isBusinessAiEnabled(admin, bizId, auth.business);
      if (!aiEnabledCheck) {
        return NextResponse.json(
          { ok: false, error: "Сначала подключите ИИ-ассистента в разделе «Настройки → TIYIN AI»." },
          { status: 400 }
        );
      }
      const threadId = toStr(body.threadId);
      const aiPaused = Boolean(body.aiPaused);
      await admin
        .from("tiyin_chat_threads")
        .update({ ai_paused: aiPaused })
        .eq("id", threadId)
        .eq("business_id", bizId);

      return NextResponse.json({ ok: true, aiPaused });
    }

    if (action === "send_invoice") {
      const threadId = toStr(body.threadId);
      const title = toStr(body.title);
      const amount = Math.round(toNum(body.amount, 0));

      if (!threadId || !title || amount < 100) {
        return NextResponse.json(
          { ok: false, error: "Укажите название товара/услуги и сумму от 100 ₸" },
          { status: 400 }
        );
      }

      const { data: thread } = await admin
        .from("tiyin_chat_threads")
        .select("*")
        .eq("id", threadId)
        .eq("business_id", bizId)
        .maybeSingle();

      if (!thread) {
        return NextResponse.json({ ok: false, error: "Диалог не найден" }, { status: 404 });
      }

      const invoiceCode = `INV-${Math.floor(1000 + Math.random() * 9000)}`;
      const nowIso = new Date().toISOString();

      try {
        await admin.from("invoices").insert({
          business_id: bizId,
          code: invoiceCode,
          title,
          amount,
          comment: `Выставлен в чате (${toStr(thread.client_name, "Клиент")})`,
          client_phone: toStr(thread.client_phone),
          payment_status: "unpaid",
          delivery_enabled: Boolean(auth.business.invoice_delivery_enabled),
        });
      } catch {
        // ignore if optional invoices table schema differs
      }

      try {
        await admin.from("orders").insert({
          business_id: bizId,
          order_code: invoiceCode,
          client_name: toStr(thread.client_name, "Клиент из чата"),
          client_phone: toStr(thread.client_phone, "+7"),
          total_price: amount,
          status: "new",
          payment_method: "Счёт по ссылке",
          payment_status: "unpaid",
          source: "invoice",
          comment: title,
          items: [{ name: title, price: amount, quantity: 1 }],
        });
      } catch {
        // ignore if optional orders insert fails
      }

      const bodyText = `Счёт на оплату: ${title} — ${amount.toLocaleString("ru-RU")} ₸`;
      const { data: msgRow } = await admin
        .from("tiyin_chat_messages")
        .insert({
          thread_id: threadId,
          business_id: bizId,
          sender_role: "business",
          sender_name: bizName,
          body: bodyText,
          invoice_code: invoiceCode,
          invoice_title: title,
          invoice_amount: amount,
          created_at: nowIso,
        })
        .select("*")
        .single();

      await admin
        .from("tiyin_chat_threads")
        .update({
          ai_paused: true,
          unread_business_count: 0,
          unread_client_count: Number(thread.unread_client_count || 0) + 1,
          last_message_text: `💳 ${bodyText}`,
          last_message_at: nowIso,
        })
        .eq("id", threadId);

      return NextResponse.json({
        ok: true,
        invoiceCode,
        message: msgRow,
      });
    }

    return NextResponse.json({ ok: false, error: "Неизвестное действие" }, { status: 400 });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Ошибка отправки" },
      { status: 500 }
    );
  }
}
