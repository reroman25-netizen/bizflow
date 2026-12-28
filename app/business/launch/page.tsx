import { blocksFinalReleaseEnabled } from "@/lib/blocksStudioStage";
import Dashboard from "@/app/dashboard/Dashboard";

export const dynamic = "force-dynamic";

export default function BusinessLaunch() {
  return <Dashboard unified launch blocksOnly={blocksFinalReleaseEnabled()} />;
}
