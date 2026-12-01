export const dynamic = 'force-dynamic';
import { NextRequest, NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";

export const dynamic = "force-dynamic";

const CYR_MAP: Record<string, string> = {
  а: "a", б: "b", в: "v", г: "g", д: "d", е: "e", ё: "e", ж: "zh",
  з: "z", и: "i", й: "y", к: "k", л: "l", м: "m", н: "n", о: "o",
  п: "p", р: "r", с: "s", т: "t", у: "u", ф: "f", х: "h", ц: "ts",
  ч: "ch", ш: "sh", щ: "sch", ъ: "", ы: "y", ь: "", э: "e", ю: "yu",
  я: "ya", ә: "a", і: "i", ң: "n", ғ: "g", ү: "u", ұ: "u", қ: "k",
  ө: "o", һ: "h",
};

function makeRefCode(label: string): string {
  const lower = label.toLowerCase().trim();
  let translit = "";
  for (const ch of lower) {
    if (CYR_MAP[ch] !== undefined) {
      translit += CYR_MAP[ch];
    } else if (/[a-z0-9]/.test(ch)) {
      translit += ch;
    } else if (ch === " " || ch === "-" || ch === "_") {
      translit += "-";
    }
  }
  const base = translit
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 18) || "link";

  const suffix = Math.random().toString(36).slice(2, 5);
  return `${base}-${suffix}`;
}

function getSinceIso(period: string): string | null {
  const now = Date.now();
  if (period === "today") {
    // Начало текущих суток по времени Казахстана (UTC+5)
    const kzOffsetMs = 5 * 60 * 60 * 1000;
    const kzNow = new Date(now + kzOffsetMs);
    kzNow.setUTCHours(0, 0, 0, 0);
    return new Date(kzNow.getTime() - kzOffsetMs).toISOString();
  }
  if (period === "7d") {
    return new Date(now - 7 * 24 * 60 * 60 * 1000).toISOString();
  }
  if (period === "30d") {
    return new Date(now - 30 * 24 * 60 * 60 * 1000).toISOString();
  }
  return null;
}

async function getOwnedBusiness(req: NextRequest) {
  const authHeader = req.headers.get("authorization") || "";
  const token = authHeader.replace(/^Bearer\s+/i, "").trim();
  if (!token) return null;

  const admin = getSupabaseAdmin();
  const { data: userRes, error: userErr } = await admin.auth.getUser(token);
  if (userErr || !userRes.user) return null;

  const { data: biz } = await admin
    .from("businesses")
    .select("id, slug")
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

    const period = req.nextUrl.searchParams.get("period") || "7d";
    const sinceIso = getSinceIso(period);
    const { admin, business } = owned;

    const linksRes = await admin
      .from("business_tracking_links")
      .select("id, label, code, created_at")
      .eq("business_id", business.id)
      .order("created_at", { ascending: false });

    if (linksRes.error) {
      return NextResponse.json({
        ok: true,
        needsMigration: true,
        links: [],
        stats: { totalVisits: 0, directCount: 0, qrCount: 0, customCounts: {} },
      });
    }

    let visitsQuery = admin
      .from("business_visits")
      .select("ref_code")
      .eq("business_id", business.id)
      .limit(20000);

    if (sinceIso) {
      visitsQuery = visitsQuery.gte("created_at", sinceIso);
    }

    const visitsRes = await visitsQuery;
    const rows = Array.isArray(visitsRes.data) ? visitsRes.data : [];

    let directCount = 0;
    let qrCount = 0;
    const customCounts: Record<string, number> = {};

    for (const row of rows) {
      const code = String(row.ref_code || "direct");
      if (code === "direct") {
        directCount += 1;
      } else if (code === "qr") {
        qrCount += 1;
      } else {
        customCounts[code] = (customCounts[code] || 0) + 1;
      }
    }

    return NextResponse.json({
      ok: true,
      links: linksRes.data || [],
      stats: {
        totalVisits: rows.length,
        directCount,
        qrCount,
        customCounts,
      },
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Ошибка загрузки ссылок" },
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
    const label = String(body?.label || "").trim().slice(0, 50);
    if (!label) {
      return NextResponse.json(
        { error: "Введите название для ссылки (например: TikTok или Instagram)" },
        { status: 400 }
      );
    }

    const { admin, business } = owned;
    const code = makeRefCode(label);

    const { data, error } = await admin
      .from("business_tracking_links")
      .insert({
        business_id: business.id,
        label,
        code,
      })
      .select("id, label, code, created_at")
      .single();

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    return NextResponse.json({ ok: true, link: data });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Ошибка создания ссылки" },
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
      return NextResponse.json({ error: "Не указана ссылка" }, { status: 400 });
    }

    const { admin, business } = owned;
    const { error } = await admin
      .from("business_tracking_links")
      .delete()
      .eq("id", id)
      .eq("business_id", business.id);

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Ошибка удаления ссылки" },
      { status: 500 }
    );
  }
}
