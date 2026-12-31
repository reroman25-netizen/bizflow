import type { MetadataRoute } from "next";
import { NextResponse } from "next/server";
import { tiyinOsHome } from "@/lib/tiyinOsRoutes";

export function GET() {
  const manifest: MetadataRoute.Manifest = {
    name: "TIYIN OS",
    short_name: "TIYIN OS",
    description:
      "Главная TIYIN OS, кабинет бизнеса и сервисы платформы.",
    id: "/dashboard",
    start_url: tiyinOsHome,
    scope: "/business/",
    display: "standalone",
    orientation: "portrait",
    background_color: "#F5F5F7",
    theme_color: "#ffffff",
    icons: [
      {
        src: "/business/icon/192",
        sizes: "192x192",
        type: "image/png",
      },
      {
        src: "/business/icon/512",
        sizes: "512x512",
        type: "image/png",
      },
    ],
  };
  return NextResponse.json(manifest, { headers: { "Content-Type": "application/manifest+json" } });
}
