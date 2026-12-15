import { NextRequest } from "next/server";
import { verifyTelegramWebhookSecret } from "@/lib/courierTelegramAuth";
export async function POST(req: NextRequest) {
  const token = process.env.TELEGRAM_AUTH_BOT_TOKEN;
  if (
    !token ||
    !verifyTelegramWebhookSecret(
      req.headers.get("x-telegram-bot-api-secret-token"),
      process.env.TIYIN_ID_WEBHOOK_SECRET,
    )
  )
    return new Response(null, { status: 403 });
  // Acknowledge queued updates without issuing codes or triggering Telegram retries.
  return new Response(null, { status: 204 });
}
