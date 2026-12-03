import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "TIYIN Курьер — Кабинет курьера",
    short_name: "TIYIN Курьер",
    description:
      "Мобильный кабинет курьера TIYIN OS: заказы на доставку, живая карта маршрута и навигация.",
    start_url: "/courier",
    scope: "/courier",
    display: "standalone",
    orientation: "portrait",
    background_color: "#F5F5F7",
    theme_color: "#1D1D1F",
    icons: [
      {
        src: "/icon-192.png",
        sizes: "192x192",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/icon-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
  };
}
