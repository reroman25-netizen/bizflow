import { createHash, timingSafeEqual } from "node:crypto";
import { NextRequest } from "next/server";
import { accessJson } from "@/lib/orderAccess";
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
    return accessJson({ ok: true, ...await runOrderOutboxTick() });
  } catch {
    return accessJson({ ok: false, error: "Outbox unavailable" }, 503);
  }
}
