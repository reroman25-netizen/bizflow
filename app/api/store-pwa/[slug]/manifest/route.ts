import { NextRequest, NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";

export const dynamic = "force-dynamic";

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ slug: string }> }
) {
  const { slug: rawSlug } = await context.params;
  const slug = decodeURIComponent(rawSlug || "").trim();

  let appName = "Магазин";
  let shortName = "Магазин";
  let description = "Онлайн-витрина";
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
        const fullName = String(biz.name || "").trim();
        const customShort = String(biz.pwa_short_name || "").trim();
        if (fullName) appName = fullName;
        shortName = (customShort || fullName || "Магазин").slice(0, 12);
        description = String(biz.tagline || "").trim() || description;
        themeColor = String(biz.brand_color || "").trim() || themeColor;
      }
    } catch {
      // fallback to defaults
    }
  }

  const storePath = slug ? `/${encodeURIComponent(slug)}` : "/";
  const iconUrl = slug
    ? `/api/store-pwa/${encodeURIComponent(slug)}/icon`
    : "/tiyin-mark-light.png";

  const manifest = {
    id: storePath,
    name: appName,
    short_name: shortName,
    description,
    start_url: storePath,
    scope: storePath,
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
