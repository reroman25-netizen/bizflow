import type { Metadata } from "next";
import { StorefrontPwaWorker } from "@/components/StorefrontPwaWorker";
import { getStorefrontPwa } from "@/lib/storefrontPwaServer";

export const dynamic = "force-dynamic";

async function readStorefrontPwa(slug: string) {
  try {
    return await getStorefrontPwa(slug);
  } catch {
    // Keep the storefront available if the metadata lookup fails.
    return null;
  }
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const store = await readStorefrontPwa((await params).slug);
  if (!store) {
    return { title: "Онлайн-витрина", applicationName: null, manifest: null, appleWebApp: null };
  }

  const appleIconUrl = store.iconUrl(180);
  return {
    title: store.name,
    description: store.description,
    applicationName: store.enabled ? store.name : null,
    manifest: store.enabled ? store.manifestUrl : null,
    appleWebApp: store.enabled ? { capable: true, title: store.shortName, statusBarStyle: "default" } : null,
    icons: {
      icon: [{ url: store.iconUrl(192), sizes: "192x192", type: "image/png" }],
      apple: [{ url: appleIconUrl, sizes: "180x180", type: "image/png" }],
    },
    openGraph: {
      title: store.businessName,
      description: store.description,
      images: store.logoUrl ? [{ url: store.logoUrl }] : undefined,
    },
  };
}

export default async function BusinessStorefrontLayout({ children, params }: {
  children: React.ReactNode;
  params: Promise<{ slug: string }>;
}) {
  const store = await readStorefrontPwa((await params).slug);
  return store?.enabled
    ? <StorefrontPwaWorker key={store.id} scope={store.scope}>{children}</StorefrontPwaWorker>
    : <>{children}</>;
}
