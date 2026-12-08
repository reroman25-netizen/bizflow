import { notFound } from "next/navigation";
import BusinessStorefrontPage from "../page";
import { getStorefrontPwa } from "@/lib/storefrontPwaServer";

export default async function StorefrontLaunch({ params, searchParams }: {
  params: { slug: string };
  searchParams: { business?: string | string[] };
}) {
  const store = await getStorefrontPwa(params.slug);
  // A shortcut of an old business must never open a different tenant after slug reuse.
  if (!store || (searchParams.business !== undefined && searchParams.business !== store.id)) {
    notFound();
  }

  return <BusinessStorefrontPage />;
}
