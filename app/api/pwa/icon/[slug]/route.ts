import { NextRequest, NextResponse } from "next/server";
import { ImageResponse } from "next/og";
import { createElement } from "react";
import { getStorefrontPwa, type StorefrontPwa } from "@/lib/storefrontPwaServer";

export const dynamic = "force-dynamic";

const noCache = { "Cache-Control": "no-store, max-age=0" };
const maxLogoBytes = 5 * 1024 * 1024;
const imageTypes = new Set(["image/png", "image/jpeg", "image/webp"]);

async function loadLogo(store: StorefrontPwa) {
  if (!store.logoUrl) return null;

  try {
    const url = new URL(store.logoUrl);
    const origin = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL || "");
    const prefix = `/storage/v1/object/public/tiyin-media/${store.id}/logos/`;
    // Only the public logo object written by the existing dashboard upload.
    if (url.origin !== origin.origin || url.username || url.password ||
        !url.pathname.startsWith(prefix) ||
        !/^[a-zA-Z0-9_.-]+$/.test(url.pathname.slice(prefix.length))) return null;
    const response = await fetch(url, { cache: "no-store", redirect: "error", signal: AbortSignal.timeout(3000) });
    const type = response.headers.get("content-type")?.split(";")[0].toLowerCase() || "";
    if (!response.ok || !imageTypes.has(type) || !response.body ||
        Number(response.headers.get("content-length")) > maxLogoBytes) {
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
        if (bytes > maxLogoBytes) {
          await reader.cancel();
          return null;
        }
        chunks.push(value);
      }
    } finally {
      reader.releaseLock();
    }
    return `data:${type};base64,${Buffer.concat(chunks).toString("base64")}`;
  } catch {
    return null;
  }
}

function renderIcon(store: StorefrontPwa, size: number, logo: string | null) {
  const initials = Array.from(store.shortName).slice(0, 2).join("").toUpperCase();
  return new ImageResponse(
    createElement("div", {
      style: {
        display: "flex", alignItems: "center", justifyContent: "center",
        width: "100%", height: "100%", background: store.themeColor, color: "#fff",
        fontSize: Math.round(size * 0.42), fontWeight: 800, overflow: "hidden",
      },
    }, logo ? createElement("img", { src: logo, width: size, height: size,
      alt: "", style: { objectFit: "contain" } }) : initials),
    { width: size, height: size, headers: noCache },
  );
}

export async function GET(req: NextRequest, { params }: { params: { slug: string } }) {
  try {
    const store = await getStorefrontPwa(params.slug);
    if (!store) return new NextResponse(null, { status: 404, headers: noCache });
    const requested = Number(req.nextUrl.searchParams.get("size"));
    const size = requested === 180 || requested === 192 ? requested : 512;
    const logo = await loadLogo(store);
    if (logo) {
      try {
        const image = await renderIcon(store, size, logo).arrayBuffer();
        return new NextResponse(image, { headers: { ...noCache, "Content-Type": "image/png" } });
      } catch {
        // A corrupt or unsupported logo must not prevent installation.
      }
    }
    return renderIcon(store, size, null);
  } catch {
    return new NextResponse(null, { status: 503, headers: noCache });
  }
}
