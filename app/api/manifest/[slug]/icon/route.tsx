import { NextRequest } from "next/server";
import { ImageResponse } from "next/og";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";

export const dynamic = "force-dynamic";

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ slug: string }> }
) {
  const { slug: rawSlug } = await context.params;
  const slug = decodeURIComponent(rawSlug || "").trim();

  let logoUrl = "";
  let brandColor = "#111827";
  let initials = "TS";

  if (slug) {
    try {
      const admin = getSupabaseAdmin();
      const { data: biz } = await admin
        .from("businesses")
        .select("name, pwa_short_name, logo_url, brand_color")
        .eq("slug", slug)
        .maybeSingle();

      if (biz) {
        logoUrl = String(biz.logo_url || "").trim();
        brandColor = String(biz.brand_color || "").trim() || "#111827";
        const label =
          String(biz.pwa_short_name || "").trim() ||
          String(biz.name || "").trim() ||
          "TS";
        initials = label.slice(0, 2).toUpperCase();
      }
    } catch {
      // ignore
    }
  }

  return new ImageResponse(
    (
      <div
        style={{
          width: "512px",
          height: "512px",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: brandColor,
          color: "#FFFFFF",
          fontSize: "200px",
          fontWeight: 800,
          letterSpacing: "-0.04em",
          overflow: "hidden",
        }}
      >
        {logoUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={logoUrl}
            alt={initials}
            width={512}
            height={512}
            style={{
              width: "512px",
              height: "512px",
              objectFit: "cover",
            }}
          />
        ) : (
          <span>{initials}</span>
        )}
      </div>
    ),
    {
      width: 512,
      height: 512,
      headers: {
        "Cache-Control": "no-store, max-age=0",
      },
    }
  );
}
