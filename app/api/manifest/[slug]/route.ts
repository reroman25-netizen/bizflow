import { NextRequest, NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";

export const dynamic = "force-dynamic";

export async function GET(
  req: NextRequest,
  context?: { params?: Promise<{ slug?: string }> }
) {
  const resolvedParams = context?.params ? await context.params : {};
  const fromPath = decodeURIComponent(resolvedParams?.slug || "").trim();
  const fromQuery = decodeURIComponent(
    new URL(req.url).searchParams.get("slug") || ""
  ).trim();
  const slug = (fromPath || fromQuery).replace(/^\/+|\/+$/g, "");

  let name = "Витрина";
  let shortName = "Витрина";
  let description = "Онлайн-витрина магазина";
  let themeColor = "#111827";

  if (slug) {
    try {
      const admin = getSupabaseAdmin();
      const { data: biz } = await admin
        .from("businesses")
        .select("name, pwa_short_name, tagline, brand_color")
        .eq("slug", slug)
        .maybeSingle();

      if (biz) {
        const rawName = String(biz.name || "").trim();
        const rawShort = String(biz.pwa_short_name || "").trim();
        if (rawName) name = rawName;
        shortName = (rawShort || rawName || "Витрина").slice(0, 12);
        description = String(biz.tagline || "").trim() || description;
        themeColor = String(biz.brand_color || "").trim() || themeColor;
      }
    } catch {
      // fallback
    }
  }

  const startUrl = slug ? `/${encodeURIComponent(slug)}?pwa_store=${encodeURIComponent(slug)}` : "/";
  const iconUrl = slug
    ? `/api/manifest/${encodeURIComponent(slug)}/icon`
    : "/tiyin-mark-light.png";

  const manifest = {
    name,
    short_name: shortName,
    description,
    start_url: startUrl,
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    background_color: "#FFFFFF",
    theme_color: themeColor,
    icons: [
      {
        src: iconUrl,
        sizes: "192x192",
        type: "image/png",
        purpose: "any",
      },
      {
        src: iconUrl,
        sizes: "512x512",
        type: "image/png",
        purpose: "any maskable",
      },
    ],
  };

  return new NextResponse(JSON.stringify(manifest, null, 2), {
    status: 200,
    headers: {
      "Content-Type": "application/manifest+json; charset=utf-8",
      "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0",
    },
  });
}
