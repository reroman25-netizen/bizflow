import { get as httpsGet } from "node:https";
import { createHash } from "node:crypto";
import sharp from "sharp";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { privateTelegramActor, courierUuid as uuid } from "@/lib/courierTelegramAuth";
import { decryptToken, ManagedTelegramApiError, storefrontUrl, telegram } from "@/lib/managedTelegram.server";
import { storePrivateConnectMedia, storefrontImageBucket } from "@/lib/storefrontMedia";
import {
  telegramEvents, renderTelegramTemplate, telegramHtml,
  type TelegramEvent, type TelegramPost, type TelegramTemplates,
} from "@/lib/shopTelegram";

type Admin = ReturnType<typeof getSupabaseAdmin>;
type Binding = { botId: number; businessId: string; appId: string; name: string; username: string; ciphertext: string };
type Settings = { enabled: boolean; welcome: TelegramPost; notifications: TelegramTemplates; menu_label?: string };
type Dispatch = Binding & { destinationKind?: "channel" | "group"; recipient: number; threadId: string | null; settings: Settings | null; beforeSend?: () => Promise<void> };
type Job = {
  id: string; bot_id: number; recipient: number; claim_token: string; attempts: number;
  kind: "incoming" | "start" | "consent" | "notification" | "reply" | "test" | "campaign";
  payload: Record<string, unknown>;
};
type CatalogItem = { id: string; name: string; price: number; description?: string; image_url?: string };
const bucket = "tiyin-connect-private";
const mediaLimit = 12 * 1024 * 1024;
const ownerError = "Нет доступа к Telegram-боту этой витрины.";
const command = /^\/(start|subscribe|unsubscribe)(?:@([A-Za-z0-9_]+))?(?: +([\w-]{1,64}))?$/;
const mediaExtensions: Record<string, string> = {
  "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/gif": "gif",
  "video/mp4": "mp4", "video/webm": "webm", "video/quicktime": "mov", "audio/ogg": "ogg",
  "application/pdf": "pdf",
};

class BadRequest extends Error {
  constructor(message: string, readonly status = 400) { super(message); }
}

class DeliverySkipped extends Error {}

async function deliver(bot: Dispatch, method: string, params: Record<string, unknown> | FormData) {
  await bot.beforeSend?.();
  return telegram<{ message_id: number }>(token(bot), method, params);
}

function checked<T>(result: { data: T; error: unknown }): T {
  if (result.error) throw new Error("Telegram shop storage unavailable");
  return result.data;
}

function trim(value: unknown, limit: number) {
  return typeof value === "string" ? Array.from(value.trim()).slice(0, limit).join("") : "";
}

function token(bot: Binding) { return decryptToken(bot.botId, bot.ciphertext); }

function mediaPath(bot: Binding, path: unknown): path is string {
  return typeof path === "string" && path.startsWith(`${bot.businessId}/${bot.appId}/`) &&
    /^[a-f0-9-]{36}\.(jpg|png|webp|mp4)$/.test(path.split("/").at(-1) || "") && path.split("/").length === 3;
}

function postValue(bot: Binding, input: unknown, allowEmptyCaption = false): TelegramPost {
  if (!input || typeof input !== "object") throw new BadRequest("Заполните сообщение.");
  const raw = input as TelegramPost;
  const text = trim(raw.text, raw.media ? 800 : 3800);
  if (!text && !(allowEmptyCaption && raw.media)) throw new BadRequest("Введите текст сообщения.");
  if (raw.media && (!mediaPath(bot, raw.media.path) || !["photo", "video"].includes(raw.media.kind) ||
      (raw.media.kind === "video") !== raw.media.path.endsWith(".mp4"))) throw new BadRequest("Выберите медиа этой витрины.");
  if (raw.buttons && (!Array.isArray(raw.buttons) || raw.buttons.length > 3)) throw new BadRequest("Доступно до трёх ссылок.");
  const buttons = raw.buttons?.map(button => {
    const label = trim(button?.text, 48);
    let url: URL;
    try { url = new URL(button?.url); } catch { throw new BadRequest("Укажите HTTPS-ссылку для кнопки."); }
    if (!label || url.protocol !== "https:" || url.username || url.password || url.href.length > 512) {
      throw new BadRequest("Укажите название и HTTPS-ссылку для кнопки.");
    }
    return { text: label, url: url.href };
  });
  return { text, format: raw.format === "basic" ? "basic" : "plain", media: raw.media, buttons, contact: raw.contact === true, bonus: raw.bonus === true };
}

function shopButton(bot: Binding, text = "Открыть магазин", suffix = "") {
  return { text, web_app: { url: storefrontUrl(bot.appId) + suffix } };
}

async function readStream(response: NodeJS.ReadableStream, limit: number) {
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const raw of response) {
    const value = Buffer.isBuffer(raw) ? raw : Buffer.from(raw);
    size += value.length;
    if (size > limit) throw new BadRequest("Файл превышает допустимый размер.");
    chunks.push(value);
  }
  return Buffer.concat(chunks);
}

async function telegramFile(bot: Binding, fileId: string, limit = mediaLimit): Promise<Buffer> {
  const secret = token(bot);
  const file = await telegram<{ file_path?: string; file_size?: number }>(secret, "getFile", { file_id: fileId });
  if (!file.file_path || !/^[A-Za-z0-9_]+\/[A-Za-z0-9_.-]+$/.test(file.file_path) ||
      (file.file_size ?? 0) > limit) throw new BadRequest("Вложение недоступно или слишком велико.");
  return new Promise((resolve, reject) => {
    const fail = () => reject(new Error("Telegram file download failed"));
    const request = httpsGet({ hostname: "api.telegram.org", path: `/file/bot${secret}/${file.file_path}`,
      signal: AbortSignal.timeout(12_000) }, async response => {
      if (response.statusCode !== 200) { response.resume(); return fail(); }
      try { resolve(await readStream(response, limit)); }
      catch (error) { reject(error instanceof BadRequest ? error : new Error("Telegram file download failed")); }
    });
    request.on("error", fail);
  });
}

function mediaForm(key: string, data: Uint8Array, type: string, name: string, params: Record<string, unknown>) {
  const form = new FormData();
  for (const [field, value] of Object.entries(params)) {
    form.set(field, typeof value === "object" ? JSON.stringify(value) : String(value));
  }
  form.set(key, new Blob([new Uint8Array(data)], { type }), name);
  return form;
}

async function sendPost(admin: Admin, bot: Dispatch, post: TelegramPost, buttons: object[], item?: CatalogItem) {
  const chat = bot.recipient;
  let text = telegramHtml(post.text, post.format);
  let photo = item?.image_url || "";
  if (item) {
    text = telegramHtml(`${item.name}\n${item.price} ₸\n${trim(item.description, 260)}\n\n`) + text;
    // Use only an existing image from the same business's public catalog storage.
    const origin = process.env.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/$/, "");
    const prefix = origin + "/storage/v1/object/public/" + storefrontImageBucket + "/" + bot.businessId + "/";
    if (!photo.startsWith(prefix) || !/^(products|covers)\/[a-z\d_.-]+$/i.test(photo.slice(prefix.length))) photo = "";
  }
  const base = { chat_id: chat, parse_mode: "HTML", ...(buttons.length ? { reply_markup: {
    inline_keyboard: buttons.map(button => [button]),
  } } : {}) };
  if (post.media) {
    const blob = checked(await admin.storage.from(bucket).download(post.media.path));
    if (!blob || blob.size > mediaLimit) throw new BadRequest("Медиа недоступно.");
    const mediaKey = post.media.kind;
    return deliver(bot, mediaKey === "video" ? "sendVideo" : "sendPhoto",
      mediaForm(mediaKey, new Uint8Array(await blob.arrayBuffer()), blob.type, post.media.path.split("/").at(-1)!, {
        ...base, caption: text,
      }));
  }
  if (photo) return deliver(bot, "sendPhoto", { ...base, photo, caption: text });
  return deliver(bot, "sendMessage", { ...base, text });
}

function welcomeButtons(bot: Dispatch, post: TelegramPost) {
  return [
    shopButton(bot, bot.settings?.menu_label),
    ...(post.contact ? [{ text: "Связаться с нами", url: "https://t.me/" + bot.username + "?start=contact" }] : []),
    ...(post.bonus ? [shopButton(bot, "Мои бонусы", "?account=1")] : []),
    ...(post.buttons ?? []),
  ];
}

async function readCatalog(bot: Binding): Promise<CatalogItem[]> {
  const response = await fetch(storefrontUrl(bot.appId) + "/view", {
    cache: "no-store", redirect: "error", signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) throw new BadRequest("Не удалось загрузить опубликованные товары.");
  const view = await response.json();
  const products: CatalogItem[] = Array.isArray(view.products) ? view.products : [];
  const published = view.blocksStudio
    ? new Set<string>(view.blocksStudio.storefront?.products?.map((item: { id: string }) => item.id) || [])
    : null;
  return products
    .filter(item => (!published || published.has(item.id)) && typeof item.id === "string" && uuid.test(item.id) && typeof item.name === "string" && Number.isFinite(item.price))
    .map(({ id, name, price, image_url, description }) => ({ id, name: trim(name, 160), price, image_url, description: trim(description, 500) }));
}

const orderPreview = { номер: "TEST-1048", имя: "Тестовый покупатель", сумма: "8 500", статус: "Принят", бонусы: "85" };
function notificationBody(event: TelegramEvent, settings: Settings | null, sample: Record<string, string>) {
  return { text: renderTelegramTemplate(settings?.notifications?.[event]?.text || telegramEvents[event][1], sample) };
}

async function receiveIdentity(admin: Admin, bot: Dispatch) {
  return checked(await admin.rpc("telegram_shop_thread", { p_bot: bot.botId, p_user: bot.recipient })) as string;
}

async function incoming(admin: Admin, job: Job, bot: Dispatch) {
  const id = await receiveIdentity(admin, bot);
  if (!id) throw new Error("Telegram dialog unavailable");
  let body = trim(job.payload.text, 4000);
  let attachment: string | null = null;
  const fileId = trim(job.payload.fileId, 240);
  if (fileId) {
    const hash = createHash("sha256").update(job.id).digest("hex").slice(0, 32);
    const attachmentId = hash.replace(/^(........)(....)(....)(....)/, "$1-$2-$3-$4-");
    const existing = checked(await admin.from("connect_attachments").select("id").eq("business_id", bot.businessId)
      .eq("thread_id", id).eq("id", attachmentId).maybeSingle());
    if (existing) attachment = existing.id;
    else {
      try {
        const media = await telegramFile(bot, fileId);
        const contentType = trim(job.payload.contentType, 80);
        const extension = mediaExtensions[contentType] || "bin";
        const { path, error } = await storePrivateConnectMedia(admin, {
          businessId: bot.businessId, threadId: id, body: media, extension,
          contentType: mediaExtensions[contentType] ? contentType : "application/octet-stream",
        });
        if (error || !path) throw new Error("Telegram attachment storage unavailable");
        try {
          checked(await admin.from("connect_attachments").insert({ id: attachmentId, business_id: bot.businessId,
            thread_id: id, uploader: "customer", object_path: path, content_type: mediaExtensions[contentType] ? contentType : "application/octet-stream",
            filename: trim(job.payload.filename, 100).replace(/[\x00-\x1f/\\]/g, "_") || "telegram." + extension,
          }));
        } catch (error) {
          await admin.storage.from(bucket).remove([path]).catch(() => {});
          throw error;
        }
        attachment = attachmentId;
      } catch (error) {
        if (!(error instanceof BadRequest)) throw error;
        body = (body + "\nВложение недоступно или превышает 12 МБ.").trim();
      }
    }
  }
  if (!body && !attachment) return;
  checked(await admin.rpc("connect_send", {
    p_business: bot.businessId, p_thread: id, p_sender: "customer", p_operation: job.id,
    p_body: body, p_reply: null, p_reference: null, p_attachment: attachment,
  }));
}

async function forwardReply(admin: Admin, job: Job, bot: Dispatch) {
  const messageId = Number(job.payload.messageId);
  if (!bot.threadId || !Number.isSafeInteger(messageId)) throw new BadRequest("Диалог недоступен.");
  const message = checked(await admin.from("connect_messages").select("body,reference")
    .eq("business_id", bot.businessId).eq("thread_id", bot.threadId).eq("id", messageId).eq("sender", "business").single());
  const attachment = checked(await admin.from("connect_attachments").select("object_path,filename,content_type")
    .eq("business_id", bot.businessId).eq("thread_id", bot.threadId).eq("message_id", messageId).maybeSingle());
  const body = [message?.body, message?.reference?.title].filter(Boolean).join("\n");
  if (!attachment) {
    await deliver(bot, "sendMessage", { chat_id: bot.recipient, text: trim(body, 4096) });
    return;
  }
  const blob = checked(await admin.storage.from(bucket).download(attachment.object_path));
  if (!blob || blob.size > mediaLimit) throw new BadRequest("Вложение превышает 12 МБ.");
  const type: string = attachment.content_type;
  const field = type === "audio/ogg" ? "voice" : type === "video/mp4" ? "video" :
    ["image/jpeg", "image/png"].includes(type) ? "photo" : "document";
  const method = { photo: "sendPhoto", video: "sendVideo", voice: "sendVoice", document: "sendDocument" }[field];
  const fullText = trim(body, 1024);
  await deliver(bot, method, mediaForm(field, new Uint8Array(await blob.arrayBuffer()), type, attachment.filename, {
    chat_id: bot.recipient, caption: fullText,
  }));
}

export async function ingestShopTelegram(webhook: string, raw: unknown) {
  const update = raw as { update_id?: number; message?: {
    from?: { id?: number; is_bot?: boolean; first_name?: string; last_name?: string; username?: string };
    chat?: { id?: number; type?: string }; text?: string; caption?: string;
    photo?: { file_id: string }[]; video?: { file_id: string; mime_type?: string };
    voice?: { file_id: string; mime_type?: string }; document?: { file_id: string; mime_type?: string; file_name?: string };
  } } | null;
  const m = update?.message;
  const user = privateTelegramActor(m?.from, m?.chat);
  if (!user || !m || !Number.isSafeInteger(update?.update_id) || update!.update_id! < 0) return;
  const text = trim(m.text || m.caption, 4000);
  const action = command.exec(text);
  if (!action && m.text?.startsWith("/")) return;
  const file = m.photo?.at(-1) ?? m.video ?? m.voice ?? m.document;
  if (!text && !file) return;
  const kind = action?.[1] === "start" ? "start" : action ? "consent" : "incoming";
  const admin = getSupabaseAdmin();
  if (action?.[2]) {
    const current = checked(await admin.rpc("tiyin_managed_bot_webhook", { p_webhook: webhook }));
    if (typeof current?.username !== "string" || current.username.toLowerCase() !== action[2].toLowerCase()) return;
  }
  checked(await admin.rpc("telegram_shop_ingest", {
    p_webhook: webhook, p_update: update!.update_id, p_user: Number(user),
    p_name: trim([m.from?.first_name, m.from?.last_name].filter(Boolean).join(" "), 160) || "Покупатель Telegram",
    p_username: trim(m.from?.username, 32) || null, p_kind: kind,
    p_payload: kind === "incoming" ? {
      text, fileId: trim(file?.file_id, 240), filename: trim(m.document?.file_name, 100),
      contentType: m.photo ? "image/jpeg" : m.voice ? "audio/ogg" :
        m.video?.mime_type || (m.video ? "video/mp4" : m.document?.mime_type),
    } : kind === "consent" ? { choice: action?.[1] } : { mode: action?.[3] === "contact" ? "contact" : "welcome" },
  }));
}

async function dispatchJob(admin: Admin, job: Job, bot: Dispatch) {
  if (job.kind === "incoming") { await incoming(admin, job, bot); return "sent"; }
  if (job.kind === "reply") { await forwardReply(admin, job, bot); return "sent"; }
  if (job.kind === "consent") {
    const optedIn = job.payload.choice === "subscribe";
    await deliver(bot, "sendMessage", { chat_id: bot.recipient, text: optedIn
      ? "Вы подписались на рекламные сообщения этого магазина. Для отказа отправьте /unsubscribe."
      : "Вы отписались от рекламных сообщений. Уведомления о заказах сохранятся." });
    return "sent";
  }
  if (job.kind === "notification") {
    const event = job.payload.event as TelegramEvent;
    if (!telegramEvents[event] || !bot.settings?.notifications?.[event]?.enabled) return "skipped";
    const order = checked(await admin.from("orders").select("order_code,client_name,total_price,status,bonus_earned")
      .eq("business_id", bot.businessId).eq("id", job.payload.orderId).maybeSingle());
    if (!order) return "skipped";
    const statuses: Record<string, string> = { new: "Новый", in_progress: "Принят", done: "Выполнен", cancelled: "Отменён" };
    const shop = checked(await admin.from("businesses").select("slug").eq("id", bot.businessId).maybeSingle());
    const track = shop?.slug && uuid.test(String(job.payload.orderId))
      ? { text: "Открыть заказ", url: new URL("/track/" + job.payload.orderId +
        "?shop=" + encodeURIComponent(shop.slug), storefrontUrl(bot.appId)).href } : null;
    await sendPost(admin, bot, notificationBody(event, bot.settings, {
      номер: order.order_code, имя: order.client_name || "Покупатель", сумма: String(order.total_price),
      статус: ["preparing", "ready", "courier"].includes(event) ? telegramEvents[event][0] : statuses[order.status] ?? "",
      бонусы: String(order.bonus_earned ?? 0),
    }), event === "bonus" ? [shopButton(bot, "Мои бонусы", "?account=1")] : track ? [track] : []);
    return "sent";
  }
  if (job.kind === "start" && job.payload.mode === "contact") {
    await deliver(bot, "sendMessage", {
      chat_id: bot.recipient, text: "Напишите сообщение в этом чате. Команда магазина увидит его во «Входящих».",
    });
    return "sent";
  }
  if (job.kind === "start" || job.payload.mode === "welcome") {
    const stored = job.kind === "test" ? job.payload.post as TelegramPost : bot.settings?.welcome;
    const post: TelegramPost = stored?.text ? stored : { text: "Добро пожаловать в «" + bot.name + "»!" };
    const consent = job.kind === "start" ? "\n\nРеклама магазина: /subscribe · отказ: /unsubscribe." : "";
    await sendPost(admin, bot, { ...post, text: post.text + consent }, welcomeButtons(bot, post));
    return "sent";
  }
  if (job.payload.mode === "notification") {
    const event = job.payload.event as TelegramEvent;
    await sendPost(admin, bot, { text: renderTelegramTemplate(
      trim(job.payload.text, 2800) || telegramEvents[event][1], orderPreview,
    ) }, []);
    return "sent";
  }
  const post = job.payload.post as TelegramPost;
  const item = job.payload.item as CatalogItem | undefined;
  if (item && !(await readCatalog(bot)).some(product => product.id === item.id)) return "skipped";
  if (job.payload.version === 3) {
    if (process.env.TIYIN_TELEGRAM_V3 !== "1") return "skipped";
    const suffix = item && job.payload.cta !== "Открыть магазин" ? "?product=" + item.id : "";
    const cta = typeof job.payload.cta === "string" ? job.payload.cta : "";
    const button = !cta ? null : bot.destinationKind
      ? { text: cta, url: mainAppLink(bot, suffix ? item?.id : undefined) }
      : shopButton(bot, cta, suffix);
    if (bot.destinationKind) {
      if (typeof job.payload.actor !== "string") return "skipped";
      await checkChat(admin, bot, job.payload.actor, bot.destinationKind, bot.recipient, job.payload.pin ? "pin" : undefined);
      if (button) await ensureMainApp(bot);
    }
    const message = await sendPost(admin, bot, post, button ? [button] : [], item);
    if (job.payload.pin === true && bot.destinationKind) {
      try {
        await bot.beforeSend?.();
        if (await telegram<boolean>(token(bot), "pinChatMessage", {
          chat_id: bot.recipient, message_id: message.message_id, disable_notification: true,
        }) !== true) throw Error();
      } catch { throw new Error("Telegram message sent, pin unconfirmed"); }
    }
    return "sent";
  }
  const buttons = [...(item ? [shopButton(bot, "Посмотреть товар", "?product=" + encodeURIComponent(item.id))] : []),
    ...(post.buttons ?? [])];
  await sendPost(admin, bot, post, buttons, item);
  return "sent";
}

export async function runShopTelegramTick(priorityOnly = false) {
  if (process.env.TIYIN_TELEGRAM_V2 !== "1") return 0;
  const admin = getSupabaseAdmin();
  const stopAt = Date.now() + 10_000;
  let claimed = 0;
  for (let index = 0; index < (priorityOnly ? 1 : 8) && Date.now() < stopAt; index++) {
    const job = checked(await admin.rpc(priorityOnly ? "telegram_shop_claim_priority" : "telegram_shop_claim")) as Job | null;
    if (!job) break;
    claimed++;
    const addressed = checked(await admin.rpc("telegram_shop_dispatch", { p_job: job.id, p_claim: job.claim_token })) as Dispatch | null;
    let state: "sent" | "skipped" | "queued" | "failed" | "uncertain" = "skipped";
    let due = Date.now();
    if (addressed) {
      addressed.beforeSend = async () => {
        const latest = checked(await admin.rpc("telegram_shop_dispatch", { p_job: job.id, p_claim: job.claim_token }));
        if (!latest) throw new DeliverySkipped();
      };
      try { state = await dispatchJob(admin, job, addressed) as "sent" | "skipped"; }
      catch (error) {
        if (error instanceof DeliverySkipped) state = "skipped";
        else if (error instanceof ManagedTelegramApiError && error.code === 429 && job.attempts < 6) {
          state = "queued";
          due += (error.retryAfter ?? 30) * 1000;
          checked(await admin.from("telegram_shop_settings").upsert({
            bot_id: addressed.botId, business_id: addressed.businessId, app_id: addressed.appId,
            retry_until: new Date(due).toISOString(),
          }, { onConflict: "bot_id" }));
        } else if (job.kind === "incoming" && job.attempts < 4 && !(error instanceof BadRequest)) {
          state = "queued";
          due += job.attempts * 30_000;
        } else if ((error instanceof ManagedTelegramApiError && error.code < 500) || error instanceof BadRequest) {
          state = "failed";
          if (error instanceof ManagedTelegramApiError && error.code === 401) {
            await saveSettings(admin, addressed, { enabled: false });
            checked(await admin.rpc("telegram_shop_disable", { p_bot: job.bot_id }));
          }
          if (error instanceof ManagedTelegramApiError && error.code === 403 && job.kind !== "incoming" && !addressed.destinationKind) {
            checked(await admin.from("telegram_shop_audience").update({ available: false })
              .eq("bot_id", job.bot_id).eq("user_id", job.recipient));
          }
        } else state = "uncertain";
      }
    }
    checked(await admin.from("telegram_shop_jobs").update({
      state, claim_token: null, due_at: new Date(due).toISOString(),
    }).eq("id", job.id).eq("claim_token", job.claim_token));
    if (!priorityOnly && addressed && job.kind !== "incoming") await new Promise(resolve => setTimeout(resolve, 1100));
  }
  return claimed;
}

async function ownerSession(req: Request) {
  const auth = req.headers.get("authorization");
  if (!auth?.startsWith("Bearer ")) throw new BadRequest(ownerError, 401);
  const admin = getSupabaseAdmin();
  const { data, error } = await admin.auth.getUser(auth.slice(7).trim());
  if (error || !data.user || data.user.is_anonymous) throw new BadRequest(ownerError, 401);
  return { admin, ownerId: data.user.id };
}

async function ownerBinding(req: Request, scope: { businessId: unknown; appId: unknown; botId: unknown }) {
  const { businessId, appId, botId } = scope;
  if (typeof businessId !== "string" || !uuid.test(businessId) || typeof appId !== "string" || !uuid.test(appId) ||
      !Number.isSafeInteger(botId) || Number(botId) <= 0) throw new BadRequest("Выберите витрину и бота.");
  const { admin, ownerId } = await ownerSession(req);
  const bot = checked(await admin.rpc("telegram_shop_binding", {
    p_actor: ownerId, p_business: businessId, p_app: appId, p_bot: botId,
  })) as Binding | null;
  if (!bot) throw new BadRequest(ownerError, 404);
  return { bot, admin, ownerId };
}

async function currentSettings(admin: Admin, bot: Binding) {
  return checked(await admin.from("telegram_shop_settings").select("enabled,welcome,notifications,menu_label")
    .eq("bot_id", bot.botId).eq("business_id", bot.businessId).eq("app_id", bot.appId)
    .maybeSingle()) as Settings | null;
}

async function saveSettings(admin: Admin, bot: Binding, patch: Partial<Settings>) {
  checked(await admin.from("telegram_shop_settings").upsert({
    bot_id: bot.botId, business_id: bot.businessId, app_id: bot.appId, ...patch,
  }, { onConflict: "bot_id" }));
}

async function readProfile(bot: Binding) {
  const key = token(bot);
  const [name, description, short, menu, photo] = await Promise.all([
    telegram<{ name: string }>(key, "getMyName"),
    telegram<{ description: string }>(key, "getMyDescription"),
    telegram<{ short_description: string }>(key, "getMyShortDescription"),
    telegram<{ text?: string }>(key, "getChatMenuButton"),
    telegram<{ total_count: number }>(key, "getUserProfilePhotos", { user_id: bot.botId, limit: 1 }),
  ]);
  return { name: name.name, description: description.description, shortDescription: short.short_description,
    menuLabel: menu.text || "Открыть магазин", hasPhoto: photo.total_count > 0 };
}

async function profileMutation(admin: Admin, bot: Binding, body: Record<string, unknown>) {
  const key = token(bot);
  const name = trim(body.name, 64);
  const menuLabel = trim(body.menuLabel, 48);
  if (!name || !menuLabel) throw new BadRequest("Укажите имя бота и название кнопки.");
  const menu = await telegram<{ web_app?: { url: string } }>(key, "getChatMenuButton");
  const url = menu.web_app?.url;
  if (!url?.startsWith("https://")) throw new BadRequest("В Telegram не настроена кнопка витрины.", 409);
  for (const [method, params] of [
    ["setMyName", { name }],
    ["setMyDescription", { description: trim(body.description, 512) }],
    ["setMyShortDescription", { short_description: trim(body.shortDescription, 120) }],
    ["setChatMenuButton", { menu_button: { type: "web_app", text: menuLabel, web_app: { url } } }],
  ] as const) {
    if (await telegram<boolean>(key, method, params) !== true) throw new Error("Telegram profile update failed");
  }
  await saveSettings(admin, bot, { menu_label: menuLabel });
}

async function campaignOverview(admin: Admin, bot: Binding) {
  const campaigns = checked(await admin.from("telegram_shop_campaigns")
    .select("id,kind,payload,scheduled_at,expanded,cancelled").eq("bot_id", bot.botId)
    .eq("business_id", bot.businessId).order("created_at", { ascending: false }).limit(20));
  const rows = campaigns ?? [];
  if (!rows.length) return [];
  // Four exact totals per page through one aggregate RPC, including failed and uncertain sends.
  const counts = checked(await admin.rpc("telegram_shop_campaign_counts", { p_bot: bot.botId, p_ids: rows.map(row => row.id) }));
  return rows.map(row => ({ ...row, counts: counts?.[row.id] ?? {} }));
}

async function targetCount(admin: Admin, bot: Binding, marketing = true) {
  const query = admin.from("telegram_shop_audience").select("user_id", { count: "exact", head: true })
    .eq("bot_id", bot.botId).eq("business_id", bot.businessId).eq("available", true);
  const result = await (marketing ? query.not("marketing_at", "is", null) : query);
  if (result.error) throw new Error("Telegram audience count failed");
  return result.count ?? 0;
}

async function queueTest(admin: Admin, bot: Binding, ownerId: string, payload: Record<string, unknown>) {
  const profile = checked(await admin.from("profiles").select("telegram_id").eq("id", ownerId).maybeSingle());
  const recipient = Number(profile?.telegram_id);
  if (!Number.isSafeInteger(recipient) || recipient <= 0) throw new BadRequest("Привяжите Telegram к TIYIN ID владельца.", 409);
  const reachable = checked(await admin.from("telegram_shop_audience").select("user_id").eq("bot_id", bot.botId)
    .eq("business_id", bot.businessId).eq("available", true).eq("user_id", recipient).maybeSingle());
  if (!reachable) throw new BadRequest("Отправьте /start в личном чате с этим ботом, затем повторите.", 409);
  checked(await admin.from("telegram_shop_jobs").upsert({
    bot_id: bot.botId, recipient, kind: "test", event_key: "test:" + Math.floor(Date.now() / 5000), payload,
  }, { onConflict: "bot_id,event_key,recipient", ignoreDuplicates: true }));
}

async function contentForCampaign(bot: Binding, body: Record<string, unknown>, v3 = false) {
  if (body.kind !== "product" && body.kind !== "publication") throw new BadRequest("Выберите тип публикации.");
  if (body.kind === "publication") return { post: postValue(bot, body.post, v3) };
  const item = (await readCatalog(bot)).find(product => product.id === body.productId);
  if (!item) throw new BadRequest("Товар должен быть опубликован в этой витрине.");
  const raw = body.post as TelegramPost | undefined;
  if (v3) return { item, post: { text: trim(raw?.text, 360) } };
  return { item, post: postValue(bot, { text: trim(raw?.text, 360) || "Подробнее о товаре", format: raw?.format }) };
}

function safeResult(value: unknown, status = 200) {
  return Response.json(value, { status, headers: { "cache-control": "no-store" } });
}

async function managementBody(req: Request, multipart: boolean) {
  const limit = multipart ? mediaLimit + 16384 : 64 * 1024;
  const stream = req.body?.getReader();
  if (!stream) throw new BadRequest("Запрос пуст.");
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { value, done } = await stream.read();
    if (done) break;
    size += value.length;
    if (size > limit) {
      await stream.cancel().catch(() => {});
      throw new BadRequest("Запрос слишком большой.", 413);
    }
    chunks.push(value);
  }
  const buffer = Buffer.concat(chunks);
  try {
    return multipart
      ? await new Response(buffer, { headers: { "content-type": req.headers.get("content-type")! } }).formData()
      : JSON.parse(buffer.toString("utf8")) as Record<string, unknown>;
  } catch {
    throw new BadRequest("Неверный формат запроса.");
  }
}

export async function manageShopTelegram(req: Request) {
  if (process.env.TIYIN_TELEGRAM_V2 !== "1") return safeResult({ error: "Управление ботами ещё не включено." }, 404);
  try {
    if (!req.headers.get("authorization")?.startsWith("Bearer ")) throw new BadRequest(ownerError, 401);
    const length = Number(req.headers.get("content-length"));
    if (length > mediaLimit + 16384) throw new BadRequest("Запрос слишком большой.", 413);
    const url = new URL(req.url);
    const value = req.method === "GET" ? Object.fromEntries(url.searchParams) :
      await managementBody(req, req.headers.get("content-type")?.startsWith("multipart/form-data") === true);
    const form = value instanceof FormData ? value : null;
    const body: Record<string, unknown> = value instanceof FormData ? Object.fromEntries(value) : value;
    if (!body || typeof body !== "object" || Array.isArray(body)) throw new BadRequest("Неверный формат запроса.");
    if (process.env.TIYIN_TELEGRAM_V3 === "1" && req.method === "GET" && body.action === "workspace") {
      const { admin, ownerId } = await ownerSession(req);
      const shops = checked(await admin.rpc("telegram_shop_workspace", { p_owner: ownerId })) as {
        id: string; businessId: string; name: string; botId: number | null; username: string | null;
      }[];
      if (body.appId !== undefined) {
        if (typeof body.appId !== "string" || !uuid.test(body.appId)) throw new BadRequest("Выберите приложение.");
        const shop = shops.find(item => item.id === body.appId);
        if (body.bot !== undefined) {
          const botId = Number(body.bot);
          if (!shop || !Number.isSafeInteger(botId) || botId <= 0) return safeResult({ shops: [] });
          const binding = checked(await admin.rpc("telegram_shop_binding", {
            p_actor: ownerId, p_business: shop.businessId, p_app: shop.id, p_bot: botId,
          })) as Binding | null;
          return safeResult({ shops: binding ? [{ id: binding.appId, businessId: binding.businessId,
            name: binding.name, botId: binding.botId, username: binding.username }] : [] });
        }
        if (shop) return safeResult({ shops: [shop] });
        // Drafts and legacy apps are absent from the published Telegram list.
        const business = checked(await admin.from("businesses").select("id")
          .eq("owner_id", ownerId).eq("is_active", true).maybeSingle());
        if (!business) return safeResult({ shops: [] });
        const result = await admin.rpc("tiyin_apps_workspace", { p_actor: ownerId, p_action: "get",
          p_id: body.appId, p_args: { business: business.id } });
        if (result.error && !["P0002", "42501"].includes(result.error.code)) throw Error();
        const app = result.error ? null : result.data;
        return safeResult({ shops: app?.id === body.appId ? [{
          id: app.id, name: app.name, businessId: business.id, eligible: false,
        }] : [] });
      }
      if (body.businessId === undefined) return safeResult({ shops });
      if (typeof body.businessId !== "string" || !uuid.test(body.businessId)) throw new BadRequest(ownerError);
      const connections = shops.filter(shop => shop.businessId === body.businessId && shop.botId);
      if (!connections.length) return safeResult({ shops: [] });
      const [channels, settings] = await Promise.all([
        admin.from("telegram_shop_destinations").select("app_id,bot_id,title")
          .eq("business_id", body.businessId).eq("kind", "channel").in("app_id", connections.map(shop => shop.id)),
        admin.from("telegram_shop_settings").select("app_id,bot_id,enabled")
          .eq("business_id", body.businessId).in("bot_id", connections.map(shop => shop.botId)),
      ]);
      const titles = new Map((checked(channels) ?? []).map(channel => [channel.app_id + "/" + channel.bot_id, channel.title]));
      const paused = new Set((checked(settings) ?? []).filter(row => !row.enabled).map(row => row.app_id + "/" + row.bot_id));
      return safeResult({ shops: connections.map(shop => {
        const key = shop.id + "/" + shop.botId;
        return { ...shop, channel: titles.get(key), enabled: !paused.has(key) };
      }) });
    }
    const { bot, admin, ownerId } = await ownerBinding(req, {
      businessId: body.businessId, appId: body.appId, botId: Number(body.botId),
    });
    if (process.env.TIYIN_TELEGRAM_V3 === "1" && String(body.action).startsWith("workspace-")) {
      return await manageWorkspace({ req, bot, admin, ownerId, body });
    }
    if (req.method === "GET") {
      if (body.action === "avatar") {
        const result = await telegram<{ photos: { file_id: string }[][] }>(token(bot), "getUserProfilePhotos", { user_id: bot.botId, limit: 1 });
        const id = result.photos?.[0]?.at(-1)?.file_id;
        if (!id) return new Response(null, { status: 404 });
        const photo = await telegramFile(bot, id, 4 * 1024 * 1024);
        return new Response(new Uint8Array(photo), { headers: { "content-type": "image/jpeg",
          "cache-control": "private, no-store", "x-content-type-options": "nosniff" } });
      }
      if (body.action === "commands" && process.env.TIYIN_TELEGRAM_V3 === "1") {
        return safeResult({ commands: await telegram(token(bot), "getMyCommands") });
      }
      if (body.action === "products") return safeResult({ products: await readCatalog(bot) });
      const settings = await currentSettings(admin, bot);
      if (body.action === "profile") return safeResult(await readProfile(bot));
      const [audience, reachable, campaigns] = await Promise.all([
        targetCount(admin, bot), targetCount(admin, bot, false), campaignOverview(admin, bot),
      ]);
      return safeResult({ username: bot.username, shop: bot.name, settings, audience, reachable, campaigns });
    }

    if (["profile", "avatar", "upload", "test", "campaign", "commands"].includes(String(body.action))) {
      const allowed = checked(await admin.rpc("telegram_shop_rate_limit", { p_bot: bot.botId, p_action: body.action === "commands" ? "profile" : body.action }));
      if (!allowed) throw new BadRequest("Слишком частые запросы. Повторите через несколько секунд.", 429);
    }
    if (body.action === "commands" && process.env.TIYIN_TELEGRAM_V3 === "1") {
      const labels = body.labels as Record<string, unknown> | undefined;
      const commands = ["start", "subscribe", "unsubscribe"].map(command => ({ command, description: trim(labels?.[command], 128) }));
      if (commands.some(item => !item.description)) throw new BadRequest("Заполните описания команд.");
      if (await telegram<boolean>(token(bot), "setMyCommands", { commands }) !== true) throw Error();
    } else if (body.action === "profile") await profileMutation(admin, bot, body);
    else if (body.action === "avatar" || body.action === "upload") {
      const file = form?.get("file");
      if (!(file instanceof File) || file.size < 1 || file.size > (body.action === "avatar" ? 4 * 1024 * 1024 : mediaLimit)) {
        throw new BadRequest("Выберите файл допустимого размера.");
      }
      const data = Buffer.from(await file.arrayBuffer());
      if (body.action === "avatar") {
        const input = sharp(data, { limitInputPixels: 16000000 });
        const info = await input.metadata().catch(() => null);
        if (!info?.format || !["jpeg", "png", "webp"].includes(info.format)) throw new BadRequest("Выберите JPG, PNG или WebP.");
        const jpeg = await input.rotate().resize(512, 512, { fit: "cover" }).jpeg().toBuffer();
        const payload = mediaForm("icon", jpeg, "image/jpeg", "profile.jpg", { photo: { type: "static", photo: "attach://icon" } });
        if (await telegram<boolean>(token(bot), "setMyProfilePhoto", payload) !== true) throw new Error("Telegram profile photo was rejected");
      } else {
        const video = data.subarray(4, 8).toString("ascii") === "ftyp";
        const input = video ? null : sharp(data, { limitInputPixels: 16000000 });
        const info = input ? await input.metadata().catch(() => null) : null;
        if (!video && (!info?.format || !["jpeg", "png", "webp"].includes(info.format))) {
          throw new BadRequest("Выберите фото JPG, PNG, WebP или видео MP4.");
        }
        const { path, error } = await storePrivateConnectMedia(admin, {
          businessId: bot.businessId, threadId: bot.appId, body: input ? await input.rotate().resize({
            width: 1400, height: 1400, fit: "inside", withoutEnlargement: true,
          }).jpeg().toBuffer() : data,
          extension: video ? "mp4" : "jpg", contentType: video ? "video/mp4" : "image/jpeg",
        });
        if (error || !path) throw new Error("Telegram media storage unavailable");
        return safeResult({ media: { kind: video ? "video" : "photo", path } });
      }
    } else if (body.action === "welcome") await saveSettings(admin, bot, { welcome: postValue(bot, body.post) });
    else if (body.action === "notifications") {
      const candidates = body.templates as TelegramTemplates | undefined;
      const notifications: TelegramTemplates = {};
      for (const event of Object.keys(telegramEvents) as TelegramEvent[]) {
        const value = candidates?.[event];
        if (value) notifications[event] = { enabled: value.enabled === true,
          text: trim(value.text, 2800) || telegramEvents[event][1] };
      }
      await saveSettings(admin, bot, { notifications });
    } else if (body.action === "enable" || body.action === "disable") {
      if (body.action === "enable") {
        const me = await telegram<{ id: number }>(token(bot), "getMe");
        if (me.id !== bot.botId) throw new BadRequest("Проверьте подключение Telegram-бота.", 409);
        await saveSettings(admin, bot, { enabled: true });
      } else {
        await saveSettings(admin, bot, { enabled: false });
        checked(await admin.rpc("telegram_shop_disable", { p_bot: bot.botId }));
      }
    } else if (body.action === "test" || body.action === "campaign") {
      const settings = await currentSettings(admin, bot);
      if (settings?.enabled === false) throw new BadRequest("Включите сообщения бота.", 409);
      if (body.action === "test" && body.mode === "welcome") {
        await queueTest(admin, bot, ownerId, { mode: "welcome", post: postValue(bot, body.post) });
      } else if (body.action === "test" && body.mode === "notification") {
        const event = body.event as TelegramEvent;
        if (typeof event !== "string" || !Object.hasOwn(telegramEvents, event)) throw new BadRequest("Выберите событие.");
        await queueTest(admin, bot, ownerId, { mode: "notification", event, text: trim(body.text, 2800) });
      } else {
        const payload = await contentForCampaign(bot, body);
        if (body.action === "test") await queueTest(admin, bot, ownerId, payload);
        else {
          if (body.confirmed !== true || typeof body.operationId !== "string" || !uuid.test(body.operationId)) {
            throw new BadRequest("Подтвердите массовую отправку.");
          }
          const due = typeof body.scheduledAt === "string" && body.scheduledAt ? Date.parse(body.scheduledAt) : Date.now();
          if (!Number.isFinite(due) || due < Date.now() - 60_000 || due > Date.now() + 90 * 86400_000) {
            throw new BadRequest("Укажите дату в пределах 90 дней.");
          }
          if (!await targetCount(admin, bot)) throw new BadRequest("Пока нет подписчиков, согласившихся на рассылки.", 409);
          checked(await admin.from("telegram_shop_campaigns").upsert({
            id: body.operationId, bot_id: bot.botId, business_id: bot.businessId, app_id: bot.appId,
            payload, kind: body.kind, scheduled_at: new Date(due).toISOString(),
          }, { onConflict: "id", ignoreDuplicates: true }));
        }
      }
      return safeResult({ queued: true }, 202);
    } else throw new BadRequest("Действие недоступно.");
    return safeResult({ ok: true });
  } catch (error) {
    if (error instanceof BadRequest) return safeResult({ error: error.message }, error.status);
    return safeResult({ error: "Операция не подтверждена. Обновите данные перед повтором." }, 503);
  }
}

function mainAppLink(bot: Binding, product?: string) {
  if (!/^\w{5,32}$/.test(bot.username)) throw new BadRequest("Проверьте username бота.");
  return "https://t.me/" + bot.username + "?startapp=" + (product ? "product_" + product : "shop");
}

async function ensureMainApp(bot: Binding) {
  const me = await telegram<{ id: number; has_main_web_app?: boolean }>(token(bot), "getMe");
  if (me.id !== bot.botId || !me.has_main_web_app) {
    throw new BadRequest("Настройте Main Mini App для этого бота в BotFather.", 409);
  }
}

type ChatKind = "channel" | "group";
type Chat = { id: number; type: string; title: string };
type Member = { status: string; can_post_messages?: boolean; can_edit_messages?: boolean; can_pin_messages?: boolean; can_invite_users?: boolean };
const isAdmin = (member: Member) => ["creator", "administrator"].includes(member.status);

async function checkChat(admin: Admin, bot: Binding, ownerId: string, kind: ChatKind, chatId: string | number,
  capability?: "pin" | "invite") {
  const profile = checked(await admin.from("profiles").select("telegram_id").eq("id", ownerId).maybeSingle());
  const actor = Number(profile?.telegram_id);
  if (!Number.isSafeInteger(actor) || actor <= 0 || checked(await admin.rpc("tiyin_telegram_login_actor", {
    p_telegram: String(actor), p_legacy: false,
  })) !== ownerId) throw new BadRequest("Подтвердите Telegram в разделе «Аккаунт и безопасность».", 409);

  try {
    const chat = await telegram<Chat>(token(bot), "getChat", { chat_id: chatId });
    if ((kind === "channel" ? chat.type !== "channel" : !["group", "supergroup"].includes(chat.type)) ||
        !Number.isSafeInteger(chat.id) || chat.id >= 0) throw new BadRequest("Тип чата не совпадает.");
    const [owner, member] = await Promise.all([actor, bot.botId].map(user_id =>
      telegram<Member>(token(bot), "getChatMember", { chat_id: chat.id, user_id })));
    if (!isAdmin(owner) || !isAdmin(member) || (kind === "channel" &&
        (!(member.can_post_messages || member.status === "creator") || !(owner.can_post_messages || owner.status === "creator")))) {
      throw new BadRequest("Проверьте права владельца и бота в чате.", 403);
    }
    if (capability) {
      const right = capability === "invite" ? "can_invite_users" : kind === "channel" ? "can_edit_messages" : "can_pin_messages";
      if (![owner, member].every(value => value.status === "creator" || value[right])) {
        throw new BadRequest("У владельца и бота должны быть права на это действие.", 403);
      }
    }
    return chat;
  } catch (error) {
    if (error instanceof ManagedTelegramApiError && error.code < 500 && error.code !== 429) throw new BadRequest("Telegram не подтвердил чат или права администратора.", 409);
    throw error;
  }
}

async function manageWorkspace({ req, bot, admin, ownerId, body }: {
  req: Request; bot: Binding; admin: Admin; ownerId: string; body: Record<string, unknown>;
}) {
  const scope = () => admin.from("telegram_shop_destinations").select("id,kind,chat_id,title").eq("bot_id", bot.botId)
    .eq("business_id", bot.businessId).eq("app_id", bot.appId);
  if (req.method === "GET" && body.action === "workspace-overview") {
    const [destinations, audience, reachable, campaigns, settings, me] = await Promise.all([
      scope(), targetCount(admin, bot), targetCount(admin, bot, false), campaignOverview(admin, bot), currentSettings(admin, bot),
      telegram<{ has_main_web_app?: boolean }>(token(bot), "getMe").catch(() => null),
    ]);
    const destinationJobs = campaigns.length ? checked(await admin.from("telegram_shop_jobs")
      .select("destination_id,state,campaign_id").eq("bot_id", bot.botId)
      .in("campaign_id", campaigns.map(campaign => campaign.id)).not("destination_id", "is", null)) ?? [] : [];
    const history = campaigns.map(campaign => {
      const rows = destinationJobs.filter(job => job.campaign_id === campaign.id);
      const counts: Record<string, number> = { ...campaign.counts };
      for (const row of rows ?? []) counts[row.state] = Math.max(0, (counts[row.state] ?? 1) - 1);
      const payload = campaign.payload;
      return { id: campaign.id, date: campaign.scheduled_at, expanded: campaign.expanded, cancelled: campaign.cancelled,
        title: payload?.item?.name || payload?.post?.text?.slice(0, 120) || "Публикация",
        audience: payload?.version === 3 ? payload.audience === true : true, counts,
        destinations: (payload?.targets ?? []).map((target: { id: string; title: string; kind: ChatKind }) => ({
          ...target, state: rows?.find(row => row.destination_id === target.id)?.state ?? "skipped",
        })) };
    });
    return safeResult({ destinations: checked(destinations)?.map(({ id, kind, title }) => ({ id, kind, title })),
      audience, reachable, history, enabled: settings?.enabled !== false, miniApp: me ? !!me.has_main_web_app : null,
      invite: me?.has_main_web_app ? mainAppLink(bot) : "https://t.me/" + bot.username });
  }
  if (req.method !== "POST") throw new BadRequest("Действие недоступно.", 405);
  const allowed = checked(await admin.rpc("telegram_shop_rate_limit", { p_bot: bot.botId, p_action: "campaign" }));
  if (!allowed) throw new BadRequest("Повторите через несколько секунд.", 429);

  if (body.action === "workspace-publish") {
    if (body.confirmed !== true || typeof body.operationId !== "string" || !uuid.test(body.operationId)) {
      throw new BadRequest("Подтвердите публикацию.");
    }
    const destinations = checked(await scope()) ?? [];
    const targets = Array.isArray(body.targets) ? destinations.filter(row => body.targets instanceof Array && body.targets.includes(row.kind)) : [];
    if (!Array.isArray(body.targets) || targets.length !== body.targets.length) throw new BadRequest("Выберите подключённые чаты.");
    const audience = body.audience === true;
    const pin = body.pin === true;
    if (pin && (targets.length !== 1 || audience || body.kind !== "publication")) throw new BadRequest("Выберите один чат для закрепления.");
    const cta = pin ? "Открыть магазин" : body.cta;
    if (typeof cta !== "string" || !["", "Купить", "Открыть магазин", "Подробнее"].includes(cta)) throw new BadRequest("Выберите кнопку.");
    if (targets.length && cta) await ensureMainApp(bot);
    await Promise.all(targets.map(row => checkChat(admin, bot, ownerId, row.kind, row.chat_id, pin ? "pin" : undefined)));
    const content = await contentForCampaign(bot, body, true);
    const payload = { ...content, version: 3, cta, pin, audience, actor: ownerId, targets: targets.map(({ id, kind, title }) => ({ id, kind, title })) };
    if (!checked(await admin.rpc("telegram_shop_publish", {
      p_owner: ownerId, p_business: bot.businessId, p_app: bot.appId, p_bot: bot.botId, p_id: body.operationId,
      p_kind: body.kind, p_payload: payload, p_audience: audience, p_destinations: targets.map(row => row.id),
    }))) throw new BadRequest("Проверьте подключения и согласие подписчиков на рассылку.", 409);
    return safeResult({ queued: true }, 202);
  }

  const kind = body.kind;
  if (kind !== "group" && kind !== "channel") throw new BadRequest("Выберите канал или группу.");
  const row = checked(await scope().eq("kind", kind).maybeSingle());
  if (body.action === "workspace-disconnect") {
    if (row) checked(await admin.from("telegram_shop_destinations").delete().eq("id", row.id)
      .eq("business_id", bot.businessId).eq("app_id", bot.appId).eq("bot_id", bot.botId));
    return safeResult({ ok: true });
  }
  if (body.action === "workspace-connect") {
    const value = trim(body.chat, 100);
    const privateId = value.match(/^https:\/\/t\.me\/c\/([0-9]{5,14})\/\d+\/?$/)?.[1];
    const chatId = privateId ? "-100" + privateId : value;
    if (!/^(@[a-z\d_]{5,32}|-[1-9]\d{5,15})$/i.test(chatId)) throw new BadRequest("Укажите @username, ID чата или ссылку на сообщение в закрытом чате.");
    const chat = await checkChat(admin, bot, ownerId, kind, chatId);
    if (row && row.chat_id !== chat.id) throw new BadRequest("Сначала отключите прежний чат.", 409);
    if (!row) {
      const result = await admin.from("telegram_shop_destinations").insert({
        bot_id: bot.botId, business_id: bot.businessId, app_id: bot.appId, kind,
        chat_id: chat.id, title: trim(chat.title, 160),
      });
      if (result.error?.code === "23505") throw new BadRequest("Этот чат или тип подключения уже используется.", 409);
      checked(result);
    }
    return safeResult({ ok: true });
  }
  if (!row) throw new BadRequest("Подключите чат.", 409);
  if (body.action === "workspace-check") {
    await checkChat(admin, bot, ownerId, kind, row.chat_id);
    return safeResult({ ok: true });
  }
  if (body.action === "workspace-invite") {
    await checkChat(admin, bot, ownerId, kind, row.chat_id, "invite");
    const result = await telegram<{ invite_link: string }>(token(bot), "createChatInviteLink", {
      chat_id: row.chat_id, expire_date: Math.floor(Date.now() / 1000) + 7 * 86400,
    });
    return safeResult({ url: result.invite_link });
  }
  throw new BadRequest("Действие недоступно.");
}
