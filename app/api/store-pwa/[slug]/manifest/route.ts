import type { NextRequest } from "next/server";
import { respondWithStorefrontManifest } from "@/lib/storefrontPwaServer";

export const dynamic = "force-dynamic";

export async function GET(_req: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
  return respondWithStorefrontManifest((await params).slug);
}
