import { createHash, createHmac, timingSafeEqual } from "node:crypto";

export function getCourierBotToken(): string {
  const courier = process.env.TELEGRAM_COURIER_BOT_TOKEN?.trim();
  const notifications = process.env.TELEGRAM_NOTIFY_BOT_TOKEN?.trim();
  const general = process.env.TELEGRAM_BOT_TOKEN?.trim();
  return courier && courier !== notifications && courier !== general ? courier : "";
}

export function verifyTelegramWebhookSecret(header: string | null, secret: string | undefined): boolean {
  const expected = secret?.trim() || "";
  const valid = /^[A-Za-z0-9_-]{1,256}$/;
  if (!valid.test(expected) || !header || !valid.test(header)) return false;
  const digest = (value: string) => createHash("sha256").update(value).digest();
  return timingSafeEqual(digest(expected), digest(header));
}

export function verifyCourierWebhook(header: string | null): boolean {
  return verifyTelegramWebhookSecret(header, process.env.TELEGRAM_COURIER_WEBHOOK_SECRET);
}

export function privateTelegramActor(
  user: { id?: unknown; is_bot?: boolean } | undefined,
  chat: { id?: unknown; type?: string } | undefined
): string | null {
  const id = user?.id;
  return typeof id === "number" && Number.isSafeInteger(id) && id > 0 &&
    !user?.is_bot && chat?.type === "private" && chat.id === id ? String(id) : null;
}

export function verifiedCourierMiniAppActor(initData: string, maxAgeSeconds = 300): string | null {
  return verifiedTelegramMiniAppActor(initData, getCourierBotToken(), maxAgeSeconds);
}

export function verifiedTelegramMiniAppActor(initData: string, token: string, maxAgeSeconds = 300): string | null {
  if (!token || !initData || initData.length > 8192) return null;
  const params = new URLSearchParams(initData);
  const keys = Array.from(params.keys());
  if (new Set(keys).size !== keys.length) return null;
  const hash = params.get("hash") || "";
  const authDate = Number(params.get("auth_date"));
  const age = Math.floor(Date.now() / 1000) - authDate;
  if (!/^[0-9a-f]{64}$/i.test(hash) || !Number.isSafeInteger(authDate) || age < -30 || age > maxAgeSeconds) return null;

  // Verify Telegram's Web App data-check string against the selected bot.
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

export const COURIER_SESSION_COOKIE = "__Host-tiyin-courier";
export const COURIER_SESSION_SECONDS = 12 * 60 * 60;
export const COURIER_INVITE_SECONDS = 24 * 60 * 60;
export const courierUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function courierSessionKey(): Buffer {
  const value = process.env.COURIER_SESSION_SECRET?.trim() || "";
  if (!/^[0-9a-f]{64}$/i.test(value)) throw new Error("Courier authentication configuration is invalid");
  return Buffer.from(value, "hex");
}

export function courierHash(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

export function courierConfirmationCode(invitation: string, actor: string): string {
  return createHmac("sha256", courierSessionKey())
    .update(`courier-confirmation:v1:${invitation}:${actor}`)
    .digest("hex").slice(0, 10);
}

export function courierInviteLink(token: string): string {
  const username = process.env.NEXT_PUBLIC_TELEGRAM_COURIER_BOT_USERNAME || "tiyin_courier_bot";
  if (!/^[A-Za-z0-9_]{5,32}$/.test(username)) throw new Error("Invalid courier bot username");
  return `https://t.me/${username}?start=courier_${token}`;
}

export function courierCabinetUrl(courierId: string): string {
  const origin = (process.env.NEXT_PUBLIC_SITE_URL || "https://tiyin.kz").trim().replace(/\/+$/, "");
  return `${origin}/courier?profile=${encodeURIComponent(courierId)}`;
}

interface CourierSession {
  id: string;
  businessId: string;
  telegramId: string;
  version: string;
  exp: number;
}

function sessionMac(payload: string): Buffer {
  return createHmac("sha256", courierSessionKey()).update(`courier-session:v1:${payload}`).digest();
}

export function signCourierSession(profile: Omit<CourierSession, "exp">): string {
  const exp = Math.floor(Date.now() / 1000) + COURIER_SESSION_SECONDS;
  const payload = Buffer.from(JSON.stringify({ ...profile, exp })).toString("base64url");
  return `${payload}.${sessionMac(payload).toString("hex")}`;
}

export function readCourierSession(cookie: string | undefined): CourierSession | null {
  if (!cookie || cookie.length > 700) return null;
  const parts = cookie.split(".");
  if (parts.length !== 2 || !/^[0-9a-f]{64}$/.test(parts[1])) return null;
  if (!timingSafeEqual(sessionMac(parts[0]), Buffer.from(parts[1], "hex"))) return null;
  try {
    const value = JSON.parse(Buffer.from(parts[0], "base64url").toString("utf8"));
    return typeof value.id === "string" && courierUuid.test(value.id) &&
      typeof value.businessId === "string" && courierUuid.test(value.businessId) &&
      typeof value.version === "string" && courierUuid.test(value.version) &&
      typeof value.telegramId === "string" && /^[1-9][0-9]{0,15}$/.test(value.telegramId) &&
      Number.isSafeInteger(value.exp) && value.exp > Math.floor(Date.now() / 1000) ? value : null;
  } catch {
    return null;
  }
}
