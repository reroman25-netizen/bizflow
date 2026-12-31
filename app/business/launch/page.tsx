import { redirect } from "next/navigation";
import { businessHref, businessTab, tiyinOsHome } from "@/lib/tiyinOsRoutes";

export const dynamic = "force-dynamic";

export default async function BusinessLaunch({ searchParams }: { searchParams: Promise<{ tab?: string | string[] }> }) {
  const tab = businessTab((await searchParams).tab);
  // Leave explicit cabinet links working while moving older home-screen shortcuts.
  redirect(tab ? businessHref() + "?tab=" + tab : tiyinOsHome);
}
