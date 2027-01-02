import { blocksFinalReleaseEnabled } from "@/lib/blocksStudioStage";
import Dashboard from "./Dashboard";

export const dynamic = "force-dynamic";

export default function DashboardPage() {
  return <Dashboard blocksOnly={blocksFinalReleaseEnabled()}
    telegramEnabled={process.env.TIYIN_TELEGRAM_V2 === "1" && process.env.TIYIN_TELEGRAM_V3 === "1"} />;
}
