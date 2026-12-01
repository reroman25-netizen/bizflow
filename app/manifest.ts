import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "TIYIN OS — Бизнес-кабинет",
    short_name: "TIYIN OS",
    description:
      "Управление заказами, счетами на оплату, доставкой и ИИ-ассистентом бизнеса.",
    start_url: "/dashboard",
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    background_color: "#F5F5F7",
    theme_color: "#ffffff",
    icons: [
      {
        src: "/tiyin-mark-light.png",
        sizes: "192x192",
        type: "image/png",
      },
      {
        src: "/tiyin-mark-light.png",
        sizes: "512x512",
        type: "image/png",
      },
    ],
  };
}
