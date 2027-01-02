import type { Metadata } from "next";
import Dashboard from "@/app/dashboard/Dashboard";
import { blocksFinalReleaseEnabled } from "@/lib/blocksStudioStage";

export const metadata: Metadata = {
  title: "TIYIN OS — Business Ecosystem",
  description: "Кабинет бизнеса и сервисы TIYIN.",
};

export default function Page() {
  return <Dashboard unified publicHome blocksOnly={blocksFinalReleaseEnabled()}
    telegramEnabled={process.env.TIYIN_TELEGRAM_V2 === "1" && process.env.TIYIN_TELEGRAM_V3 === "1"} />;
}
