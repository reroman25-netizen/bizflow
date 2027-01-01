import { TelegramInsets } from "@/app/business/os/TelegramInsets";
import type { Metadata, Viewport } from "next";

export const metadata: Metadata = {
  title: "TIYIN Доставка — Курьерская платформа",
  description:
    "Управление своими курьерами, диспетчерская карта и расчёт выплат в TIYIN OS.",
  manifest: "/delivery/manifest.webmanifest",
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "TIYIN Доставка",
  },
};

export const viewport: Viewport = {
  themeColor: "#f2f3f7",
  viewportFit: "cover",
};

export default function TiyinDeliveryLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return <TelegramInsets workspace>{children}</TelegramInsets>;
}
