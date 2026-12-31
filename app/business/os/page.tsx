import type { Metadata } from "next";
import { Home } from "./Home";

export const metadata: Metadata = {
  title: "TIYIN OS — Business Ecosystem",
  description: "Кабинет бизнеса и сервисы TIYIN.",
};

export default function Page() {
  return <Home />;
}
