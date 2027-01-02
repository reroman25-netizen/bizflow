import { redirect } from "next/navigation";
import { blocksFinalReleaseEnabled } from "@/lib/blocksStudioStage";
import { businessDestination } from "@/lib/tiyinOsRoutes";
import Dashboard from "@/app/dashboard/Dashboard";

export const dynamic = "force-dynamic";

export default async function BusinessPage({ searchParams }: { searchParams: Promise<{ service?: string | string[] }> }) {
  const destination = businessDestination((await searchParams).service);
  if (destination === "telegram") redirect("/business/telegram");
  return <Dashboard key={destination ?? "business"} unified initialService={destination} blocksOnly={blocksFinalReleaseEnabled()} />;
}
