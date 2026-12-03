import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "TIYIN Доставка — Управление курьерами",
    short_name: "TIYIN Доставка",
    description:
      "Диспетчерская и курьерская платформа TIYIN OS: курьеры бизнеса, карта маршрутов, автораспределение и расчёт зарплаты.",
    start_url: "/delivery",
    scope: "/delivery",
    display: "standalone",
    orientation: "portrait",
    background_color: "#F5F5F7",
    theme_color: "#08090D",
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
