import { createHash, timingSafeEqual } from "node:crypto";
import { NextRequest } from "next/server";
import { accessJson } from "@/lib/orderAccess";
import { runConnectPushTick } from "@/lib/connectPush";
import { runShopTelegramTick } from "@/lib/shopTelegram.server";
import { runOrderOutboxTick } from "@/lib/orderOutbox";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function POST(req: NextRequest) {
  const secret = process.env.OUTBOX_WORKER_SECRET;
  const auth = req.headers.get("authorization") || "";
  const digest = (value: string) => createHash("sha256").update(value).digest();
  if (!secret || !timingSafeEqual(digest(auth), digest(`Bearer ${secret}`))) {
    return accessJson({ ok: false }, 401);
  }
  try {
    // Connect failures do not affect order processing or the cron response.
    const [orders]=await Promise.all([
      runOrderOutboxTick(),
      runConnectPushTick().catch(()=>console.warn("[connect] push tick unavailable")),
    ]);
    await runShopTelegramTick().catch(() => console.warn("[telegram shop] worker unavailable"));
    return accessJson({ ok: true, ...orders });
  } catch {
    return accessJson({ ok: false, error: "Outbox unavailable" }, 503);
  }
}
