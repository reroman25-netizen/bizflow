import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import { TelegramMiniAppInit } from "@/components/TelegramMiniAppInit";
import "./globals.css";
import "@/components/ui/system.css";

const onest = localFont({
  src: "./fonts/onest/Onest-Variable.ttf",
  weight: "400 800",
  style: "normal",
  variable: "--font-onest",
  display: "swap",
});

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  interactiveWidget: "resizes-content",
  viewportFit: "cover",
  themeColor: "#ffffff",
};

export const metadata: Metadata = {
  title: "TIYIN OS — Прямой доступ к компаниям и сервисам",
  description:
    "Найдите нужную компанию в вашем городе, откройте каталог и общайтесь с ИИ-ассистентом. Бизнесам — личный кабинет, витрина по QR и база клиентов.",
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: "TIYIN OS",
  },
  manifest: "/manifest.webmanifest",
  formatDetection: {
    telephone: false,
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="ru" className={onest.variable} data-ui-theme="light">
      <body>
        <TelegramMiniAppInit />
        {children}
      </body>
    </html>
  );
}
