import { notFound } from "next/navigation";
import type { ReactNode } from "react";

export default function DevelopmentOnly({ children }: { children: ReactNode }) {
  if (process.env.NODE_ENV !== "development" && process.env.TIYIN_UI_STUDIO_PREVIEW !== "1") {
    notFound();
  }
  return children;
}
