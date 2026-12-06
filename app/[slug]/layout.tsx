import type { Metadata } from "next";
import { createClient } from "@supabase/supabase-js";

export const dynamic = "force-dynamic";

async function getStoreMeta(slug: string) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
  const key =
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    "";
  if (!url || !key || !slug) return null;

  try {
    const supabase = createClient(url, key, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data } = await supabase
      .from("businesses")
      .select("name, pwa_short_name, tagline, logo_url, brand_color, pwa_enabled")
      .eq("slug", slug)
      .maybeSingle();
    return data;
  } catch {
    return null;
  }
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const cleanSlug = decodeURIComponent(slug || "").trim();
  const biz = await getStoreMeta(cleanSlug);

  const fullName = (biz?.name || "").trim();
  const shortName = (biz?.pwa_short_name || "").trim();
  const appTitle = shortName || fullName || "Витрина";
  const description =
    (biz?.tagline || "").trim() || `Онлайн-витрина ${fullName || appTitle}`;
  const iconUrl = `/api/manifest/${encodeURIComponent(cleanSlug)}/icon`;

  return {
    title: {
      absolute: fullName || appTitle,
    },
    description,
    manifest: `/api/manifest/${encodeURIComponent(cleanSlug)}`,
    appleWebApp: {
      capable: true,
      title: appTitle,
      statusBarStyle: "default",
    },
    icons: {
      icon: [{ url: iconUrl, sizes: "512x512", type: "image/png" }],
      apple: [{ url: iconUrl, sizes: "512x512", type: "image/png" }],
      shortcut: [iconUrl],
    },
  };
}

export default function StorefrontLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return <>{children}</>;
}
