import { NextRequest } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { beginTelegramLogin, telegramCodeActor, telegramCookie, telegramLoginEnabled, telegramSession } from "@/lib/auth/telegram.server";

export const runtime = "nodejs";

export async function POST(req: NextRequest) {
  if (!telegramLoginEnabled()) return new Response(null, { status: 404 });
  const headers = new Headers({ "cache-control": "private, no-store" });
  const origin = req.headers.get("origin");
  if (origin !== req.nextUrl.origin || req.headers.get("sec-fetch-site") === "cross-site") {
    return new Response(null, { status: 403, headers });
  }
  try {
    const input = await req.json();
    const admin = getSupabaseAdmin();
    if (input?.action !== "login" && input?.action !== "register") return new Response(null, { status: 400, headers });
    if (input.action === "register" &&
        (input.consent !== true || process.env.TIYIN_ID_TELEGRAM_REGISTRATION !== "1")) {
      return new Response(null, { status: 403, headers });
    }
    if (input.stage === "start") {
      const { id, url, cookie } = await beginTelegramLogin(admin, input.action);
      headers.set("set-cookie", cookie);
      return Response.json({ id, url }, { headers });
    }
    if (input.stage !== "finish") return new Response(null, { status: 400, headers });
    const actor = await telegramCodeActor(admin, input, req.cookies.get(telegramCookie())?.value ?? "");
    const session = await telegramSession(admin, actor, input.action === "register");
    headers.set("set-cookie", telegramCookie() + "=; Secure; Path=/; HttpOnly; SameSite=Strict; Max-Age=0");
    return Response.json({
      access_token: session.access_token, refresh_token: session.refresh_token, user_id: session.user.id,
    }, { headers });
  } catch {
    return Response.json({ error: "Вход не подтверждён. Если у вас уже есть аккаунт, войдите прежним способом и подключите Telegram в настройках." },
      { status: 401, headers });
  }
}

export async function GET(req: NextRequest) {
  if (!telegramLoginEnabled()) return new Response(null, { status: 404 });
  const token = req.headers.get("authorization")?.match(/^Bearer (.+)$/)?.[1];
  if (!token) return new Response(null, { status: 401 });
  try {
    const admin = getSupabaseAdmin();
    const { data, error } = await admin.auth.getUser(token);
    if (error || !data.user || data.user.is_anonymous) return new Response(null, { status: 401 });
    const profile = await admin.from("profiles").select("telegram_id").eq("id", data.user.id).maybeSingle();
    if (profile.error) throw Error();
    const telegram = profile.data?.telegram_id;
    const enrolled = telegram ? await admin.rpc("tiyin_telegram_login_actor", {
      p_telegram: telegram, p_legacy: process.env.TIYIN_ID_TELEGRAM_LEGACY_LOGIN === "1",
    }) : null;
    if (enrolled?.error) throw Error();
    return Response.json({ enrolled: enrolled?.data === data.user.id, linked: !!telegram },
      { headers: { "cache-control": "private, no-store" } });
  } catch {
    return new Response(null, { status: 503 });
  }
}
