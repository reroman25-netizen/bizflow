import { createHash } from "node:crypto";
import { cache } from "react";
import { NextResponse } from "next/server";
import { getSupabaseAdmin } from "./supabaseAdmin";
import { storefrontPwaPaths } from "./storefrontPwa";

export const getStorefrontPwa = cache(async (slug: string) => {
  if (!slug || slug.length > 160 || slug === "." || slug === ".." || /[/\\]/.test(slug)) {
    return null;
  }
  const admin = getSupabaseAdmin((input, init) => fetch(input, { ...init, cache: "no-store" }));
  const { data, error } = await admin.from("businesses")
    .select("id, slug, name, pwa_short_name, pwa_enabled, tagline, logo_url, brand_color")
    .eq("slug", slug).eq("is_active", true).maybeSingle();
  if (error) throw error;
  if (!data) return null;

  const businessName = data.name?.trim() || "Витрина";
  const customName = data.pwa_short_name?.trim();
  const name = customName || businessName;
  const shortName = Array.from(name).slice(0, 12).join("").trim();
  const description = data.tagline?.trim() || businessName;
  const logoUrl = data.logo_url?.trim() || "";
  const color = data.brand_color?.trim() || "";
  const themeColor = /^#[0-9a-f]{6}$/i.test(color) ? color : "#111827";
  const version = createHash("sha256").update(JSON.stringify([2, data.id, name, logoUrl, themeColor]))
    .digest("hex").slice(0, 16);

  return {
    id: data.id as string, slug: data.slug as string, enabled: data.pwa_enabled !== false,
    businessName, name, shortName, description, logoUrl, themeColor,
    ...storefrontPwaPaths(data.slug, data.id),
    manifestUrl: `/api/pwa/manifest/${encodeURIComponent(data.slug)}`,
    iconUrl: (size: number) => `/api/pwa/icon/${encodeURIComponent(data.slug)}?size=${size}&v=${version}`,
  };
});

export type StorefrontPwa = NonNullable<Awaited<ReturnType<typeof getStorefrontPwa>>>;

export function storefrontPwaManifest(store: StorefrontPwa) {
  return {
    id: `/pwa/business/${encodeURIComponent(store.id)}`,
    name: store.name,
    short_name: store.shortName,
    description: store.description,
    start_url: store.startUrl,
    scope: store.scope,
    display: "standalone",
    orientation: "portrait",
    background_color: "#ffffff",
    theme_color: store.themeColor,
    icons: [192, 512].map(size => ({
      src: store.iconUrl(size), sizes: `${size}x${size}`, type: "image/png", purpose: "any",
    })),
  };
}

export async function respondWithStorefrontManifest(slug: string) {
  const headers = { "Cache-Control": "no-store, max-age=0" };
  try {
    const store = await getStorefrontPwa(slug);
    if (!store?.enabled) return new NextResponse(null, { status: 404, headers });
    return NextResponse.json(storefrontPwaManifest(store), {
      headers: { ...headers, "Content-Type": "application/manifest+json; charset=utf-8" },
    });
  } catch {
    return new NextResponse(null, { status: 503, headers });
  }
}
