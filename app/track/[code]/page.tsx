"use client";

import { useParams } from "next/navigation";
import { LiveTrackingView } from "@/components/LiveTrackingView";

export default function OrderTrackingPage() {
  const params = useParams<{ code: string }>();
  const code = typeof params?.code === "string" ? params.code : "";

  return <LiveTrackingView code={code} />;
}
