import { redirect } from "next/navigation";
import { blocksFinalReleaseEnabled } from "@/lib/blocksStudioStage";
import { businessDestination } from "@/lib/tiyinOsRoutes";
import { appDestination } from "@/lib/tiyinAppsNavigation";
import Dashboard from "@/app/dashboard/Dashboard";

export const dynamic = "force-dynamic";

export default async function BusinessPage({ searchParams }: { searchParams: Promise<{ service?: string | string[]; app?: string; view?: string }> }) {
  const query = await searchParams;
  const destination = businessDestination(query.service);
  const app = destination === "apps" ? appDestination(query.app, query.view) : undefined;
  if (destination === "telegram") redirect("/business/telegram");
  return <Dashboard key={destination ?? "business"} unified initialService={destination} initialApp={app} blocksOnly={blocksFinalReleaseEnabled()}
    telegramEnabled={process.env.TIYIN_TELEGRAM_V2 === "1" && process.env.TIYIN_TELEGRAM_V3 === "1"} />;
}
