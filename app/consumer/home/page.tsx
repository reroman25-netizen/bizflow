import type { Metadata, Viewport } from "next";
import ConsumerApp from "./ConsumerApp";
import "@/components/business-ui/design-tokens.css";
import "./consumer.css";
export const metadata: Metadata = {
  title: "TIYIN",
  description: "Компании, покупки и бонусы",
  manifest: "/consumer/manifest.webmanifest",
  icons: { apple: "/consumer/icon/180", icon: "/consumer/icon/192" },
  appleWebApp: { capable: true, title: "TIYIN", statusBarStyle: "default" },
};
export const viewport: Viewport = {
  themeColor: "#f1f3f8",
  viewportFit: "cover",
  width: "device-width",
  initialScale: 1,
  interactiveWidget: "resizes-content",
};
export default function Page() {
  return <ConsumerApp />;
}
