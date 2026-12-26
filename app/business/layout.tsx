import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "TIYIN OS — Бизнес-кабинет",
  manifest: "/manifest.webmanifest",
  icons: { apple: "/tiyin-mark-light.png", icon: "/tiyin-mark-light.png" },
  robots: { index: false, follow: false },
};

export default function BusinessLayout({ children }: { children: React.ReactNode }) {
  return children;
}
