import { NextRequest } from "next/server";
import { ImageResponse } from "next/og";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";

export const dynamic = "force-dynamic";

async function fetchImageAsDataUrl(url: string): Promise<string | null> {
  if (!url) return null;
  try {
    const res = await fetch(url, {
      signal: AbortSignal.timeout(3000),
      cache: "no-store",
    });
    if (!res.ok) return null;
    const contentType = res.headers.get("content-type") || "image/png";
    if (!contentType.startsWith("image/")) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    return `data:${contentType};base64,${buf.toString("base64")}`;
  } catch {
    return null;
  }
}

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ slug: string }> }
) {
  const { slug: rawSlug } = await context.params;
  const slug = decodeURIComponent(rawSlug || "").trim();

  let logoDataUrl: string | null = null;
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
        const rawLogo = String(biz.logo_url || "").trim();
        brandColor = String(biz.brand_color || "").trim() || "#111827";
        const label =
          String(biz.pwa_short_name || "").trim() ||
          String(biz.name || "").trim() ||
          "TS";
        initials = label.slice(0, 2).toUpperCase();
        if (rawLogo) {
          logoDataUrl = await fetchImageAsDataUrl(rawLogo);
        }
      }
    } catch {
      // fallback to initials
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
        {logoDataUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={logoDataUrl}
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
