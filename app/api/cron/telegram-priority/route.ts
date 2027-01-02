import { createHash, timingSafeEqual } from "node:crypto";
import { runShopTelegramTick } from "@/lib/shopTelegram.server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const secret = process.env.OUTBOX_WORKER_SECRET;
  const digest = (value: string) => createHash("sha256").update(value).digest();
  if (process.env.TIYIN_TELEGRAM_PRIORITY !== "1" || !secret || !timingSafeEqual(
    digest(req.headers.get("authorization") || ""), digest("Bearer " + secret),
  )) return new Response(null, { status: 404 });
  try {
    return Response.json({ claimed: await runShopTelegramTick(true) }, { headers: { "cache-control": "no-store" } });
  } catch {
    return Response.json({ claimed: 0 }, { status: 503, headers: { "cache-control": "no-store" } });
  }
}
