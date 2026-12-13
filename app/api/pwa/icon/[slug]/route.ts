import { NextRequest, NextResponse } from "next/server";
import { ImageResponse } from "next/og";
import { createElement } from "react";
import sharp from "sharp";
import { getStorefrontPwa, type StorefrontPwa } from "@/lib/storefrontPwaServer";

import { maxPwaLogoBytes, publicPwaLogoObjectPath, pwaLogoFormat } from "@/lib/pwaLogo";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const noCache = { "Cache-Control": "no-store, max-age=0" };

async function loadLogo(store: StorefrontPwa) {
  if (!store.logoUrl) return null;

  try {
    const path = publicPwaLogoObjectPath(store.logoUrl, store.id);
    if (!path) return null;
    // Resolve historical object URLs against our Storage origin. Never fetch a saved host.
    const url = new URL(path, process.env.NEXT_PUBLIC_SUPABASE_URL);
    const response = await fetch(url, { cache: "no-store", redirect: "error", signal: AbortSignal.timeout(10000) });
    const type = response.headers.get("content-type")?.split(";")[0].trim().toLowerCase() || "";
    if (!response.ok || !response.body ||
        !["image/png", "image/jpeg", "image/jpg", "image/webp", "application/octet-stream", ""].includes(type) ||
        Number(response.headers.get("content-length")) > maxPwaLogoBytes) {
      await response.body?.cancel();
      return null;
    }

    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let bytes = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        bytes += value.byteLength;
        if (bytes > maxPwaLogoBytes) {
          await reader.cancel();
          return null;
        }
        chunks.push(value);
      }
    } finally {
      reader.releaseLock();
    }
    const content = Buffer.concat(chunks);
    const format = pwaLogoFormat(content);
    return format ? content : null;
  } catch {
    return null;
  }
}

function renderFallback(store: StorefrontPwa, size: number) {
  const initials = Array.from(store.shortName).slice(0, 2).join("").toUpperCase();
  return new ImageResponse(
    createElement("div", {
      style: {
        display: "flex", alignItems: "center", justifyContent: "center",
        width: "100%", height: "100%", background: store.themeColor, color: "#fff",
        fontSize: Math.round(size * 0.42), fontWeight: 800, overflow: "hidden",
      },
    }, initials),
    { width: size, height: size, headers: noCache },
  );
}

export async function GET(req: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
  try {
    const store = await getStorefrontPwa((await params).slug);
    if (!store) return new NextResponse(null, { status: 404, headers: noCache });
    const requested = Number(req.nextUrl.searchParams.get("size"));
    const size = requested === 180 || requested === 192 ? requested : 512;
    const logo = await loadLogo(store);
    if (logo) {
      try {
        const image = await sharp(logo, { limitInputPixels: 16_000_000 })
          .rotate()
          .resize(size, size, { fit: "contain", background: store.themeColor })
          .flatten({ background: store.themeColor })
          .png()
          .toBuffer();
        return new NextResponse(Uint8Array.from(image), { headers: { ...noCache, "Content-Type": "image/png" } });
      } catch {
        // A corrupt or unsupported logo must not prevent installation.
      }
    }
    return renderFallback(store, size);
  } catch {
    return new NextResponse(null, { status: 503, headers: noCache });
  }
}
