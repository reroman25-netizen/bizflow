import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { blocksStudioStage, blocksWorkspaceStage } from "@/lib/blocksStudioStage";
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
  if (blocksWorkspaceStage() && buyer !== "1") redirect("/business");
  return <LiveStudio app={app} guest={buyer === "1"} />;
}
