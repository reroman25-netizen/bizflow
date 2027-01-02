import { createCipheriv, createDecipheriv, createHmac, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { request as httpsRequest } from "node:https";
import sharp from "sharp";
import {
  courierUuid as uuid, privateTelegramActor, verifiedTelegramMiniAppActor, verifyTelegramWebhookSecret,
} from "@/lib/courierTelegramAuth";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";

const defaultManagerUsername = "tiyinapp";
const botToken = /^\d+:[A-Za-z0-9_-]+$/;
const telegramUsername = /^[A-Za-z0-9_]{5,32}$/;
const webhookHeader = "x-telegram-bot-api-secret-token";
const menuText = "Открыть магазин";
const titanBotUsername = "titantiyinshopbot";
const recoveryWindow = 300_000;
const recoveryPrefix = "tiyin_titan_";

type TelegramBot = { id: number; username: string; is_bot: true; can_manage_bots?: boolean };
type Claim = {
  webhookId: string; username: string; name: string; description: string | null; credentialRevision: string;
} | { busy: true };
type WebhookBot = { botId: number; appId: string; name: string; username: string; ciphertext: string; active: boolean };

function managerUsername() {
  const username = process.env.TELEGRAM_MANAGED_MANAGER_USERNAME?.trim().toLowerCase() || defaultManagerUsername;
  if (!telegramUsername.test(username)) throw new Error("Invalid Telegram manager username");
  return username;
}

function telegramId(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0;
}

function subkey(purpose: "token" | "webhook" | "recovery"): Buffer {
  const key = process.env.TELEGRAM_MANAGED_ENCRYPTION_KEY?.trim() || "";
  if (!/^[a-f0-9]{64}$/i.test(key)) throw new Error("Managed Telegram key is unavailable");
  return createHmac("sha256", Buffer.from(key, "hex")).update("tiyin-managed-bots/v1/" + purpose).digest();
}

function webhookSecret(webhookId: string): string {
  return createHmac("sha256", subkey("webhook")).update(webhookId).digest("hex");
}

function encryptToken(id: number, token: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", subkey("token"), iv);
  cipher.setAAD(Buffer.from(String(id)));
  const ciphertext = Buffer.concat([cipher.update(token, "utf8"), cipher.final()]);
  return ["enc", "v1", iv, cipher.getAuthTag(), ciphertext]
    .map(value => typeof value === "string" ? value : value.toString("base64url")).join(":");
}

export function decryptToken(id: number, stored: string): string {
  const [prefix, version, iv, tag, ciphertext] = stored.split(":");
  if (prefix !== "enc" || version !== "v1" || !ciphertext) throw new Error("Invalid managed credential");
  const decipher = createDecipheriv("aes-256-gcm", subkey("token"), Buffer.from(iv, "base64url"));
  decipher.setAAD(Buffer.from(String(id)));
  decipher.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([decipher.update(Buffer.from(ciphertext, "base64url")), decipher.final()]).toString("utf8");
}

export class ManagedTelegramApiError extends Error {
  constructor(readonly code: number, readonly retryAfter?: number) { super("Managed Telegram Bot API call failed"); }
}

export async function telegram<T>(token: string, method: string, params: Record<string, unknown> | FormData = {}): Promise<T> {
  if (!botToken.test(token)) throw new Error("Managed Telegram Bot API call failed");
  const requestBody = new Response(params instanceof FormData ? params : JSON.stringify(params));
  const body = Buffer.from(await requestBody.arrayBuffer());
  // Next.js traces fetch URLs. Telegram's Bot API embeds credentials in the request path.
  const failure = () => new Error("Managed Telegram Bot API call failed");
  return new Promise<T>((resolve, reject) => {
    const request = httpsRequest({
      hostname: "api.telegram.org", path: "/bot" + token + "/" + method,
      method: "POST", signal: AbortSignal.timeout(8_000),
      headers: {
        "content-type": params instanceof FormData
          ? requestBody.headers.get("content-type")! : "application/json",
        "content-length": body.length,
      },
    }, async response => {
      try {
        const chunks: Buffer[] = [];
        let size = 0;
        for await (const chunk of response) {
          size += chunk.length;
          if (size > 64 * 1024) throw failure();
          chunks.push(chunk);
        }
        const payload = JSON.parse(Buffer.concat(chunks).toString("utf8"));
        if (payload?.ok !== true || response.statusCode !== 200) {
          if (payload?.ok === false && payload.error_code === response.statusCode) {
            const delay = Number(payload.parameters?.retry_after);
            throw new ManagedTelegramApiError(payload.error_code,
              Number.isFinite(delay) ? Math.min(86400, Math.max(1, Math.ceil(delay))) : undefined);
          }
          throw failure();
        }
        resolve(payload.result as T);
      } catch (error) {
        reject(error instanceof ManagedTelegramApiError ? error : failure());
      }
    });
    request.on("error", () => reject(failure()));
    request.end(body);
  });
}

const businessMiniAppMaxAge = 60 * 60;

function configuredBusinessTokens() {
  return [...new Set([
    process.env.TELEGRAM_MANAGED_MANAGER_TOKEN?.trim(),
    (process.env.TELEGRAM_NOTIFY_BOT_TOKEN || process.env.TELEGRAM_BOT_TOKEN)?.trim(),
    process.env.TELEGRAM_AUTH_BOT_TOKEN?.trim(),
  ].filter((token): token is string => !!token && botToken.test(token)))];
}

function businessTelegramActor(initData: string): string | null {
  // The bot that launched the cabinet signs initData. The verified manager is
  // selected separately and is the only credential allowed to manage children.
  for (const token of configuredBusinessTokens()) {
    const actor = verifiedTelegramMiniAppActor(initData, token, businessMiniAppMaxAge);
    if (actor) return actor;
  }
  return null;
}

async function manager(receivingToken?: string) {
  const dedicated = process.env.TELEGRAM_MANAGED_MANAGER_TOKEN?.trim();
  const notify = (process.env.TELEGRAM_NOTIFY_BOT_TOKEN || process.env.TELEGRAM_BOT_TOKEN)?.trim();
  const auth = process.env.TELEGRAM_AUTH_BOT_TOKEN?.trim();
  const candidates = dedicated ? [dedicated] : [...new Set([notify, auth])];
  let unavailable = false;
  for (const token of candidates) {
    if (!token || (receivingToken !== undefined && receivingToken !== token)) continue;
    try {
      const bot = await telegram<TelegramBot>(token, "getMe");
      if (bot.is_bot && telegramId(bot.id) && bot.username?.toLowerCase() === managerUsername() && bot.can_manage_bots) {
        return { id: bot.id, token };
      }
    } catch {
      unavailable = true;
    }
  }
  if (unavailable) throw new Error("Managed Telegram identity check unavailable");
  return null;
}

async function managedToken(owner: NonNullable<Awaited<ReturnType<typeof manager>>>, id: number, username: string) {
  if (owner.id === id) throw new Error("Invalid managed Telegram bot");
  const token = await telegram<string>(owner.token, "getManagedBotToken", { user_id: id });
  const bot = await telegram<TelegramBot>(token, "getMe");
  if (bot.id !== id || !bot.is_bot || bot.username?.toLowerCase() !== username.toLowerCase()) {
    throw new Error("Managed Telegram bot identity mismatch");
  }
  return { token, username: bot.username };
}

type Admin = ReturnType<typeof getSupabaseAdmin>;
async function rpc<T>(admin: Admin, name: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await admin.rpc("tiyin_managed_bot_" + name, args);
  if (error) throw new Error("Managed Telegram storage unavailable");
  return data as T;
}

function recoveryProof(actor: string, creator: string, window: number, purpose: "start" | "request") {
  return createHmac("sha256", subkey("recovery")).update(purpose + "/" + actor + "/" + creator + "/" + window).digest();
}

function recoveryWindows() {
  const current = Math.floor(Date.now() / recoveryWindow);
  return [current, current - 1];
}

function recoveryRequestId(actor: string, creator: string, window: number) {
  return recoveryProof(actor, creator, window, "request").readInt32BE();
}

type BotOption = { botId: number; username: string; active: boolean };
type BotConnection = { canRecover: boolean; bots: BotOption[] };

export async function managedBotConnection(req: Request): Promise<Response> {
  const bearer = req.headers.get("authorization");
  if (!bearer?.startsWith("Bearer ")) return Response.json({ error: "authorization_required" }, { status: 401 });
  const input = await req.json().catch(() => null);
  if (typeof input?.businessId !== "string" || !uuid.test(input.businessId) ||
      typeof input.appId !== "string" || !uuid.test(input.appId) ||
      !["status", "recover"].includes(input.action) || typeof input.initData !== "string" ||
      input.initData.length > 8192) return Response.json({ error: "invalid_request" }, { status: 400 });

  try {
    subkey("token");
    const admin = getSupabaseAdmin();
    const { data, error } = await admin.auth.getUser(bearer.slice(7).trim());
    if (error || !data.user || data.user.is_anonymous) {
      return Response.json({ error: "authorization_required" }, { status: 401 });
    }
    const args = { p_actor: data.user.id, p_business: input.businessId, p_app: input.appId };
    const options = await rpc<BotConnection | null>(admin, "options", { ...args, p_manager: null, p_creator: null });
    if (!options) return Response.json({ error: "managed_bot_or_storefront_unavailable" }, { status: 404 });
    const creator = businessTelegramActor(input.initData);
    const owner = creator ? await manager() : null;
    if (creator && !owner) return Response.json({ error: "manager_unavailable" }, { status: 503 });
    if (input.action === "recover") {
      if (!options.canRecover || managerUsername() !== defaultManagerUsername || !creator) {
        return Response.json({ error: "telegram_identity_required" }, { status: 403 });
      }
      const [window] = recoveryWindows();
      const ticket = recoveryProof(data.user.id, creator, window, "start").subarray(0, 16).toString("base64url");
      return Response.json({ recoveryUrl: `https://t.me/${managerUsername()}?start=${recoveryPrefix}${window.toString(36)}_${ticket}` });
    }
    const accessible = creator && owner
      ? await rpc<BotConnection | null>(admin, "options", { ...args, p_manager: owner.id, p_creator: Number(creator) })
      : options;
    if (!accessible) return Response.json({ error: "managed_bot_or_storefront_unavailable" }, { status: 404 });
    const launchTime = Number(new URLSearchParams(input.initData).get("auth_date"));
    const launchState = creator ? "verified" : !input.initData ? "missing" :
      launchTime > 0 && Math.floor(Date.now() / 1000) - launchTime > businessMiniAppMaxAge ? "expired" : "invalid";
    const managementEnabled = process.env.TIYIN_TELEGRAM_V2 === "1";
    const username = managerUsername();
    return Response.json({
      ...(managementEnabled ? { managementEnabled } : {}),
      ...(username !== defaultManagerUsername ? { managerUsername: username } : {}),
      bots: creator ? accessible.bots : accessible.bots.filter(bot => bot.active)
        .map(({ username, active, botId }) => ({ username, active, ...(managementEnabled ? { botId } : {}) })),
      canRecover: Boolean(creator && accessible.canRecover && username === defaultManagerUsername),
      telegramVerified: Boolean(creator), launchState,
    });
  } catch {
    return Response.json({ error: "managed_bot_setup_unavailable" }, { status: 503 });
  }
}

async function handleTitanRecovery(update: unknown, receivingToken?: string): Promise<Response | null> {
  if (!update || typeof update !== "object" || !("message" in update)) return null;
  const message = update.message as {
    from?: { id?: number; is_bot?: boolean }; chat?: { id?: number; type?: string };
    text?: string; users_shared?: { request_id?: number; users?: { user_id?: number; username?: string }[] };
  } | null;
  const start = typeof message?.text === "string" &&
    /^\/start(?:@tiyinapp)? tiyin_titan_([0-9a-z]{1,10})_([A-Za-z0-9_-]{22})$/.exec(message.text);
  const shared = message?.users_shared;
  if (!start && !shared) return null;
  const creator = privateTelegramActor(message?.from, message?.chat);
  if (!creator || !process.env.TELEGRAM_MANAGED_ENCRYPTION_KEY) return null;

  const windows = recoveryWindows();
  try {
    const admin = getSupabaseAdmin();
    const actor = await rpc<string | null>(admin, "titan_owner", {});
    if (!actor) return null;
    if (start) {
      const window = parseInt(start[1], 36);
      if (!windows.includes(window) || !timingSafeEqual(
        recoveryProof(actor, creator, window, "start").subarray(0, 16), Buffer.from(start[2], "base64url"),
      )) return new Response(null, { status: 200 });
      const owner = await manager(receivingToken);
      if (!owner) return null;
      await telegram(owner.token, "sendMessage", {
        chat_id: Number(creator), text: "Выберите @TitanTiyinShopBot. Затем вернитесь в управление витриной Titan.",
        reply_markup: { keyboard: [[{
          text: "Выбрать бота Titan",
          request_users: { request_id: recoveryRequestId(actor, creator, window), user_is_bot: true,
            max_quantity: 1, request_username: true },
        }]], resize_keyboard: true, one_time_keyboard: true },
      });
      return new Response(null, { status: 200 });
    }

    if (!windows.some(window => recoveryRequestId(actor, creator, window) === shared?.request_id)) return null;
    const owner = await manager(receivingToken);
    if (!owner) return null;
    const member = shared?.users?.[0];
    let recovered = false;
    if (shared?.users?.length === 1 && telegramId(member?.user_id) &&
        member.username?.toLowerCase() === titanBotUsername) {
      const child = await managedToken(owner, member.user_id, titanBotUsername);
      recovered = await rpc<boolean>(admin, "recover_titan", {
        p_actor: actor, p_bot: member.user_id, p_manager: owner.id, p_creator: Number(creator),
        p_username: child.username, p_ciphertext: encryptToken(member.user_id, child.token),
      });
    }
    await telegram(owner.token, "sendMessage", {
      chat_id: Number(creator),
      text: recovered ? "Бот найден. Вернитесь в настройки витрины Titan и нажмите «Обновить»."
        : "Подключение не подтверждено. Выберите @TitanTiyinShopBot в настройках витрины Titan.",
      reply_markup: { remove_keyboard: true },
    });
    return new Response(null, { status: 200 });
  } catch {
    return new Response(null, { status: 503 });
  }
}

export async function handleManagedBotEvent(update: unknown, receivingToken?: string): Promise<Response | null> {
  if (!update || typeof update !== "object") return null;
  if (!("managed_bot" in update)) return handleTitanRecovery(update, receivingToken);
  const event = update.managed_bot as { user?: { id?: number; is_bot?: boolean }; bot?: TelegramBot } | null;
  if (event?.user?.is_bot !== false || !telegramId(event.user.id) ||
      !event.bot?.is_bot || !telegramId(event.bot.id) || !telegramUsername.test(event.bot.username ?? "")) {
    return new Response(null, { status: 400 });
  }
  try {
    // Keep the existing shared webhook behavior when this optional module is disabled.
    if (!process.env.TELEGRAM_MANAGED_ENCRYPTION_KEY) return null;
    const owner = await manager(receivingToken);
    if (!owner) return new Response(null, { status: 403 });
    const child = await managedToken(owner, event.bot.id, event.bot.username);
    await rpc(getSupabaseAdmin(), "record", {
      p_bot: event.bot.id, p_manager: owner.id, p_creator: event.user.id,
      p_username: child.username, p_ciphertext: encryptToken(event.bot.id, child.token),
    });
    return new Response(null, { status: 200 });
  } catch {
    return new Response(null, { status: 503 });
  }
}

export async function receiveManagedBotEvent(req: Request): Promise<Response> {
  const secret = process.env.TELEGRAM_MANAGED_MANAGER_WEBHOOK_SECRET;
  const legacySecrets = [process.env.TELEGRAM_WEBHOOK_SECRET,
    process.env.TIYIN_ID_WEBHOOK_SECRET, process.env.TELEGRAM_COURIER_WEBHOOK_SECRET];
  if (legacySecrets.some(legacy => legacy && legacy.trim() === secret?.trim()) ||
      !verifyTelegramWebhookSecret(req.headers.get(webhookHeader), secret)) {
    return new Response(null, { status: 403 });
  }
  const update = await req.json().catch(() => null);
  if (!update) return new Response(null, { status: 400 });
  return await handleManagedBotEvent(update) ?? new Response(null, { status: 200 });
}

function httpsOrigin(value: string): string {
  const url = new URL(value);
  if (url.protocol !== "https:" || url.origin !== value.replace(/\/$/, "")) {
    throw new Error("Managed Telegram HTTPS origin is invalid");
  }
  return url.origin;
}

export function storefrontUrl(appId: string): string {
  return httpsOrigin(process.env.TIYIN_APPS_ORIGIN || "") + "/apps/" + appId;
}

function shopButton(appId: string) {
  return { text: menuText, web_app: { url: storefrontUrl(appId) } };
}

async function profilePhoto(url: string) {
  const response = await fetch(url + "/512.png", {
    redirect: "error", cache: "no-store", signal: AbortSignal.timeout(8_000),
  });
  if (!response.ok || response.headers.get("content-type") !== "image/png" || !response.body) {
    throw new Error("Storefront icon unavailable");
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > 2 * 1024 * 1024) {
      await reader.cancel();
      throw new Error("Storefront icon too large");
    }
    chunks.push(value);
  }
  const jpeg = await sharp(Buffer.concat(chunks), { limitInputPixels: 512 * 512 }).jpeg().toBuffer();
  const form = new FormData();
  form.set("photo", JSON.stringify({ type: "static", photo: "attach://icon" }));
  form.set("icon", new Blob([new Uint8Array(jpeg)], { type: "image/jpeg" }), "icon.jpg");
  return form;
}

function fit(value: string, length: number): string {
  return Array.from(value.trim()).slice(0, length).join("");
}

export async function claimManagedBot(req: Request): Promise<Response> {
  const bearer = req.headers.get("authorization");
  if (!bearer?.startsWith("Bearer ")) return Response.json({ error: "authorization_required" }, { status: 401 });
  const input = await req.json().catch(() => null);
  if (typeof input?.businessId !== "string" || !uuid.test(input.businessId) ||
      typeof input.appId !== "string" || !uuid.test(input.appId) || !telegramId(input.botId) ||
      typeof input.initData !== "string" || input.initData.length > 8192) return Response.json({ error: "invalid_request" }, { status: 400 });

  try {
    subkey("token");
    const admin = getSupabaseAdmin();
    const { data, error } = await admin.auth.getUser(bearer.slice(7).trim());
    if (error || !data.user || data.user.is_anonymous) {
      return Response.json({ error: "authorization_required" }, { status: 401 });
    }
    const creator = businessTelegramActor(input.initData);
    if (!creator) return Response.json({ error: "telegram_identity_required" }, { status: 403 });
    const owner = await manager();
    if (!owner) return Response.json({ error: "manager_unavailable" }, { status: 503 });
    const provisionId = randomUUID();
    const claim = await rpc<Claim | null>(admin, "claim", {
      p_actor: data.user.id, p_business: input.businessId, p_app: input.appId,
      p_bot: input.botId, p_manager: owner.id, p_creator: Number(creator), p_provision: provisionId,
    });
    if (!claim) return Response.json({ error: "managed_bot_or_storefront_unavailable" }, { status: 404 });
    if ("busy" in claim) return Response.json({ error: "provisioning_in_progress" }, { status: 409 });

    let complete = false;
    try {
      const child = await managedToken(owner, input.botId, claim.username);
      const webhookUrl = httpsOrigin(process.env.NEXT_PUBLIC_SITE_URL || "") +
        "/api/telegram/managed/webhook/" + claim.webhookId;
      const hook = await telegram<{ url: string }>(child.token, "getWebhookInfo");
      if (hook.url && hook.url !== webhookUrl) {
        return Response.json({ error: "managed_bot_has_other_webhook" }, { status: 409 });
      }
      const button = shopButton(input.appId);
      const photo = await profilePhoto(button.web_app.url);
      const description = claim.description?.trim() || "Витрина «" + claim.name + "».";
      const methods = [
        ["setMyName", { name: fit(claim.name, 64) }],
        ["setMyDescription", { description: fit(description, 512) }],
        ["setMyShortDescription", { short_description: fit(description, 120) }],
        ["setMyProfilePhoto", photo],
        ["setChatMenuButton", { menu_button: { type: "web_app", ...button } }],
        ["setWebhook", {
          url: webhookUrl, secret_token: webhookSecret(claim.webhookId),
          allowed_updates: ["message"], drop_pending_updates: false,
        }],
      ] as const;
      for (const [method, params] of methods) {
        if (await telegram<boolean>(child.token, method, params) !== true) throw new Error("Managed bot setup failed");
      }
      complete = await rpc<boolean>(admin, "finish", {
        p_bot: input.botId, p_provision: provisionId, p_revision: claim.credentialRevision, p_username: child.username,
        p_ciphertext: encryptToken(input.botId, child.token),
      });
      if (!complete) throw new Error("Managed Telegram setup reservation expired");
      return Response.json({ botId: input.botId, username: child.username, storefrontUrl: button.web_app.url });
    } finally {
      if (!complete) {
        await rpc(admin, "finish", {
          p_bot: input.botId, p_provision: provisionId, p_revision: null, p_username: null, p_ciphertext: null,
        }).catch(() => {});
      }
    }
  } catch {
    return Response.json({ error: "managed_bot_setup_unavailable" }, { status: 503 });
  }
}

export async function receiveManagedShopUpdate(req: Request, webhookId: string): Promise<Response> {
  try {
    if (!uuid.test(webhookId) || !verifyTelegramWebhookSecret(req.headers.get(webhookHeader), webhookSecret(webhookId))) {
      return new Response(null, { status: 403 });
    }
    const update = await req.json().catch(() => null);
    if (process.env.TIYIN_TELEGRAM_V2 === "1") {
      const { ingestShopTelegram } = await import("@/lib/shopTelegram.server");
      await ingestShopTelegram(webhookId, update);
      return new Response(null, { status: 200 });
    }
    const m = update?.message;
    const actor = privateTelegramActor(m?.from, m?.chat);
    const command = typeof m?.text === "string" && /^\/start(?:@([A-Za-z0-9_]+))?(?:\s+[\w-]{1,64})?$/.exec(m.text);
    if (!actor || !command) return new Response(null, { status: 200 });
    const bot = await rpc<WebhookBot | null>(getSupabaseAdmin(), "webhook", { p_webhook: webhookId });
    if (!bot) return new Response(null, { status: 200 });
    if (!bot.active) return new Response(null, { status: 503 });
    if (command[1] && command[1].toLowerCase() !== bot.username.toLowerCase()) return new Response(null, { status: 200 });
    await telegram(decryptToken(bot.botId, bot.ciphertext), "sendMessage", {
      chat_id: Number(actor), text: "Добро пожаловать в «" + bot.name + "»!",
      reply_markup: { inline_keyboard: [[shopButton(bot.appId)]] },
    });
    return new Response(null, { status: 200 });
  } catch {
    return new Response(null, { status: 503 });
  }
}
