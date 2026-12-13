import { consumerOrigin } from "@/lib/consumerHost";
export function GET(req: Request) {
  return Response.json(
    {
      id: "/consumer/home",
      name: "TIYIN",
      short_name: "TIYIN",
      lang: "ru",
      start_url: "/consumer/home",
      scope: consumerOrigin(req) ? "/" : "/consumer/",
      display: "standalone",
      background_color: "#f1f3f8",
      theme_color: "#f1f3f8",
      icons: [192, 512].map((size) => ({
        src: "/consumer/icon/" + size,
        sizes: size + "x" + size,
        type: "image/png",
        purpose: "any maskable",
      })),
    },
    { headers: { Vary: "Host", "Content-Type": "application/manifest+json" } },
  );
}
