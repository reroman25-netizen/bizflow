import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { headers } from "next/headers";
import BlocksStudio from "./Studio";
import "./style.css";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "TIYIN Blocks Studio 1.0",
  robots: { index: false, follow: false },
  manifest: null,
};

export default async function BlocksStudioPage() {
  if (process.env.TIYIN_BLOCKS_STUDIO_PREVIEW !== "1") notFound();
  const host = (await headers()).get("host") ?? "";
  const previewHost = process.env.TIYIN_BLOCKS_STUDIO_PREVIEW_HOST;
  if (!/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host) && host !== previewHost)
    notFound();
  return <BlocksStudio />;
}
