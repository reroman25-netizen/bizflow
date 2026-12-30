import { notFound } from "next/navigation";
import BusinessStorefrontPage from "../Storefront";
import { getStorefrontPwa } from "@/lib/storefrontPwaServer";

export default async function StorefrontLaunch({ params, searchParams }: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ business?: string | string[] }>;
}) {
  const store = await getStorefrontPwa((await params).slug);
  // A shortcut of an old business must never open a different tenant after slug reuse.
  if (!store || ((await searchParams).business !== undefined && (await searchParams).business !== store.id)) {
    notFound();
  }

  return <BusinessStorefrontPage />;
}
