import { randomBytes } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { verifyBusinessOwnerRequest } from "@/lib/supabaseAdmin";

export const dynamic = "force-dynamic";

const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const invalid = () => NextResponse.json({ error: "Витрина не найдена" }, { status: 404 });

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

  const suffix = randomBytes(5).toString("hex");
  return `${base}-${suffix}`;
}

function getSinceIso(period: string, calendar = false): string | null {
  const now = Date.now();
  if (period === "today" || (calendar && ["7d", "30d"].includes(period))) {
    const kzOffsetMs = 5 * 60 * 60 * 1000;
    const kzNow = new Date(now + kzOffsetMs);
    kzNow.setUTCHours(0, 0, 0, 0);
    const previousDays = period === "7d" ? 6 : period === "30d" ? 29 : 0;
    return new Date(kzNow.getTime() - kzOffsetMs - previousDays * 86400000).toISOString();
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
  const auth = await verifyBusinessOwnerRequest(req.headers.get("authorization"));
  if (!auth.ok || !auth.business.is_active) return null;
  const business = req.headers.get("x-tiyin-business");
  return !business || business === auth.business.id ? auth : null;
}

async function traffic(owned: NonNullable<Awaited<ReturnType<typeof getOwnedBusiness>>>,
  app: string | null, since: string | null) {
  const result = await owned.admin.rpc("tiyin_storefront_traffic", {
    p_actor: owned.user.id, p_business: owned.business.id, p_app: app, p_since: since,
  });
  if (result.error) throw Error("Статистика витрин недоступна");
  return result.data;
}

export async function GET(req: NextRequest) {
  try {
    const owned = await getOwnedBusiness(req);
    if (!owned) {
      return NextResponse.json({ error: "Требуется авторизация" }, { status: 401 });
    }

    const period = req.nextUrl.searchParams.get("period") || "7d";
    const sinceIso = getSinceIso(period, req.nextUrl.searchParams.get("calendar") === "1");
    const { admin, business } = owned;
    const app = req.nextUrl.searchParams.get("app");
    if (app !== null && !uuid.test(app)) return invalid();
    if (app || req.nextUrl.searchParams.has("overview")) {
      const storefronts = await traffic(owned, app, sinceIso);
      if (!storefronts) return invalid();
      if (!app) return NextResponse.json({ storefronts }, {headers: {"Cache-Control": "private, no-store"}});
      const links = await admin.from("business_tracking_links").select("id,label,code,created_at")
        .eq("business_id", business.id).eq("app_id", app).order("created_at", { ascending: false });
      if (links.error) throw Error("Ссылки витрины недоступны");
      return NextResponse.json({ storefronts, links: links.data }, {headers: {"Cache-Control": "private, no-store"}});
    }

    const linksRes = await admin
      .from("business_tracking_links")
      .select("id, label, code, created_at")
      .eq("business_id", business.id)
      .is("app_id", null)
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
      .is("app_id", null)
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
    const app = req.nextUrl.searchParams.get("app");
    if (app !== null && (!uuid.test(app) || !await traffic(owned, app, new Date().toISOString()))) return invalid();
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
        app_id: app,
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
    const app = req.nextUrl.searchParams.get("app");
    if (app !== null && (!uuid.test(app) || !await traffic(owned, app, new Date().toISOString()))) return invalid();
    const deletion = admin.from("business_tracking_links").delete().eq("id", id).eq("business_id", business.id);
    const { error } = await (app ? deletion.eq("app_id", app) : deletion.is("app_id", null));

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
