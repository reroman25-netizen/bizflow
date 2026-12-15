import { NextRequest, NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { start } from "@/lib/telegramLinkStore";

export async function POST(req: NextRequest) {
  const fail = () =>
    NextResponse.json({ error: "Запросите новый код позже." }, { status: 429 });
  try {
    const { intent } = await req.json();
    if (intent !== "link") return new Response(null, { status: 410 });
    const name = process.env.NEXT_PUBLIC_TELEGRAM_BOT_USERNAME?.replace(
      /^@/,
      "",
    );
    if (
      !name ||
      !/^\w{5,32}$/.test(name) ||
      !process.env.TELEGRAM_AUTH_BOT_TOKEN ||
      !process.env.TIYIN_ID_WEBHOOK_SECRET
    )
      return fail();
    if (req.headers.get("sec-fetch-site")==="cross-site") return fail();
    const token = req.headers.get("authorization")?.match(/^Bearer (.+)$/)?.[1];
    if (!token) return new Response(null, { status: 401 });
    const db = getSupabaseAdmin();
    const { data, error } = await db.auth.getUser(token);
    if (error || !data.user || data.user.is_anonymous)
      return new Response(null, { status: 401 });
    const challenge = await start(db, "link", data.user.id);
    if (!challenge) return fail();
    const response = NextResponse.json(
      {
        id: challenge.id,
        url: "https://t.me/" + name + "?start=id_" + challenge.id,
      },
      { headers: { "Cache-Control": "no-store" } },
    );
    response.cookies.set("__Host-tiyin-id", challenge.secret, {
      secure: true,
      httpOnly: true,
      path: "/",
      sameSite: "strict",
      maxAge: 180,
    });
    return response;
  } catch {
    return fail();
  }
}
