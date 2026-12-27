import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { blocksStudioStage } from "@/lib/blocksStudioStage";
import LiveStudio from "./LiveStudio";
import "../style.css";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "TIYIN Blocks Studio · Изолированный каталог",
  robots: { index: false, follow: false },
  manifest: null,
};

export default async function Page({ searchParams }: {
  searchParams: Promise<{ app?: string; buyer?: string }>;
}) {
  if (!blocksStudioStage()) notFound();
  const { app, buyer } = await searchParams;
  return <LiveStudio app={app} guest={buyer === "1"} />;
}
