import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  try {
    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!supabaseUrl || !serviceRoleKey) {
      return NextResponse.json(
        { error: "Не настроены ключи Supabase на сервере." },
        { status: 500 }
      );
    }

    const authHeader = req.headers.get("authorization") || "";
    const accessToken = authHeader.replace(/^Bearer\s+/i, "").trim();
    if (!accessToken) {
      return NextResponse.json({ error: "Требуется авторизация." }, { status: 401 });
    }

    const admin = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const { data: userRes, error: userErr } = await admin.auth.getUser(accessToken);
    if (userErr || !userRes.user) {
      return NextResponse.json({ error: "Сессия недействительна." }, { status: 401 });
    }

    const currentUser = userRes.user;
    if (currentUser.is_anonymous || !/^tg_[0-9]+@telegram[.]tiyin[.]kz$/i.test(currentUser.email || "")) {
      return NextResponse.json({error:"Требуется аккаунт Telegram."},{status:403});
    }
    const body = await req.json();
    const cleanEmail = String(body.email || "").trim().toLowerCase();
    const password = String(body.password || "");

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(cleanEmail) || cleanEmail.endsWith("@telegram.tiyin.kz")) {
      return NextResponse.json(
        { error: "Укажите корректную электронную почту." },
        { status: 400 }
      );
    }

    if (password.length < 6) {
      return NextResponse.json(
        { error: "Пароль должен содержать минимум 6 символов." },
        { status: 400 }
      );
    }

    const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    if (!anon || cleanEmail === process.env.ADMIN_EMAIL?.trim().toLowerCase()) {
      return NextResponse.json({ error: "Адрес недоступен." }, { status: 403 });
    }
    // Auth must verify the mailbox. Never confirm a user-supplied address as administrator.
    const change = await fetch(new URL("/auth/v1/user", supabaseUrl), {
      method: "PUT", redirect: "error", cache: "no-store",
      headers: { apikey: anon, Authorization: "Bearer " + accessToken, "Content-Type": "application/json" },
      body: JSON.stringify({ email: cleanEmail, password }),
    });
    if (!change.ok) return NextResponse.json({error:"Не удалось начать привязку. Повторите вход и проверьте адрес."},{status:400});
    return NextResponse.json({ok:true,pending:true});
  } catch {
    return NextResponse.json({error:"Привязка временно недоступна."},{status:503});
  }
}
