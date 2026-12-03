import type { Metadata, Viewport } from "next";

export const metadata: Metadata = {
  title: "TIYIN Курьер — Кабинет курьера",
  description: "Заказы на доставку, карта маршрута и заработок курьера TIYIN OS.",
  manifest: "/courier/manifest.webmanifest",
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "TIYIN Курьер",
  },
};

export const viewport: Viewport = {
  themeColor: "#1D1D1F",
};

export default function TiyinCourierLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return <>{children}</>;
}
