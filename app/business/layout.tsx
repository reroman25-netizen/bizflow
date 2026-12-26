import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "TIYIN OS — Бизнес-кабинет",
  manifest: "/manifest.webmanifest",
  icons: { apple: "/business/icon/180", icon: "/business/icon/192" },
  robots: { index: false, follow: false },
};

export default function BusinessLayout({ children }: { children: React.ReactNode }) {
  return children;
}
