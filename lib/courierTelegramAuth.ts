import { createHash, createHmac, timingSafeEqual } from "node:crypto";

export function getCourierBotToken(): string {
  const courier = process.env.TELEGRAM_COURIER_BOT_TOKEN?.trim();
  const notifications = process.env.TELEGRAM_NOTIFY_BOT_TOKEN?.trim();
  const general = process.env.TELEGRAM_BOT_TOKEN?.trim();
  return courier && courier !== notifications && courier !== general ? courier : "";
}

export function verifyCourierWebhook(header: string | null): boolean {
  const expected = process.env.TELEGRAM_COURIER_WEBHOOK_SECRET?.trim() || "";
  const valid = /^[A-Za-z0-9_-]{1,256}$/;
  if (!valid.test(expected) || !header || !valid.test(header)) return false;
  const digest = (value: string) => createHash("sha256").update(value).digest();
  return timingSafeEqual(digest(expected), digest(header));
}

export function privateTelegramActor(
  user: { id?: unknown; is_bot?: boolean } | undefined,
  chat: { id?: unknown; type?: string } | undefined
): string | null {
  const id = user?.id;
  return typeof id === "number" && Number.isSafeInteger(id) && id > 0 &&
    !user?.is_bot && chat?.type === "private" && chat.id === id ? String(id) : null;
}

export function verifiedCourierMiniAppActor(initData: string): string | null {
  const token = getCourierBotToken();
  if (!token || !initData || initData.length > 8192) return null;
  const params = new URLSearchParams(initData);
  const keys = Array.from(params.keys());
  if (new Set(keys).size !== keys.length) return null;
  const hash = params.get("hash") || "";
  const authDate = Number(params.get("auth_date"));
  const age = Math.floor(Date.now() / 1000) - authDate;
  if (!/^[0-9a-f]{64}$/i.test(hash) || !Number.isSafeInteger(authDate) || age < -30 || age > 3600) return null;

  // Verify Telegram's Web App data-check string against the dedicated bot.
  params.delete("hash");
  const check = Array.from(params.entries()).map(([key, value]) => `${key}=${value}`).sort().join("\n");
  const key = createHmac("sha256", "WebAppData").update(token).digest();
  const expected = createHmac("sha256", key).update(check).digest();
  if (!timingSafeEqual(expected, Buffer.from(hash, "hex"))) return null;
  try {
    const user = JSON.parse(params.get("user") || "null");
    return privateTelegramActor(user, { type: "private", id: user?.id });
  } catch {
    return null;
  }
}
