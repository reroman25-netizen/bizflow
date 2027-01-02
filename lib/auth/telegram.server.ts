import { createHash, createPublicKey, verify } from "node:crypto";
import { createClient, type Session, type SupabaseClient } from "@supabase/supabase-js";
import { acceptOnce, consume, start } from "@/lib/telegramLinkStore";

const productionKey = createPublicKey({
  // Telegram's Ed25519 public key for third-party production Mini App validation.
  key: Buffer.from("302a300506032b6570032100e7bf03a2fa4602af4580703d88dda5bb59f32ed8b02a56c187fe7d34caed242d", "hex"),
  format: "der", type: "spki",
});
const validId = (value: string) => /^[1-9][0-9]{0,15}$/.test(value) && Number.isSafeInteger(Number(value));
const fail = (): never => { throw new Error("Telegram identity not verified"); };
export const telegramLoginEnabled = () => process.env.TIYIN_ID_TELEGRAM_LOGIN === "1";
export const telegramCookie = (app = "") => "__Host-tiyin-id" + (app ? "-" + app : "");

export async function beginTelegramLogin(admin: SupabaseClient, intent: "login" | "register", app = "") {
  const name = process.env.NEXT_PUBLIC_TELEGRAM_BOT_USERNAME?.replace(/^@/, "");
  if (!telegramLoginEnabled() || !name || !/^\w{5,32}$/.test(name) ||
      !process.env.TELEGRAM_AUTH_BOT_TOKEN || !process.env.TIYIN_ID_WEBHOOK_SECRET) return fail();
  const challenge = await start(admin, intent, null, app);
  if (!challenge) return fail();
  return { id: challenge.id, cookie: telegramCookie(app) + "=" + challenge.secret +
    "; Secure; Path=/; HttpOnly; SameSite=Strict; Max-Age=180",
    url: "https://t.me/" + name + "?start=id_" + challenge.id };
}

export async function telegramCodeActor(admin: SupabaseClient, input: Record<string, unknown>, cookie: string, app = "") {
  if (input.action !== "login" && input.action !== "register") return fail();
  const result = await consume(admin, input.action, null, String(input.id ?? ""), cookie, String(input.code ?? ""), app);
  if (!result || !validId(result)) return fail();
  return result;
}

export async function storefrontTelegramActor(admin: SupabaseClient, business: string, app: string, raw: unknown) {
  if (!telegramLoginEnabled() || typeof raw !== "string" || raw.length > 8192) return fail();
  const params = new URLSearchParams(raw);
  if (new Set(params.keys()).size !== [...params.keys()].length) return fail();
  const signature = params.get("signature") || "";
  const hash = params.get("hash") || "";
  const age = Math.floor(Date.now() / 1000) - Number(params.get("auth_date"));
  if (!/^[a-zA-Z0-9_-]{86}(?:==)?$/.test(signature) || !/^[a-f0-9]{64}$/i.test(hash) ||
      !Number.isSafeInteger(age) || age < -30 || age > 300) return fail();
  params.delete("hash");
  params.delete("signature");
  const check = [...params].map(([key,value])=>key+"="+value).sort().join("\n");
  const { data, error } = await admin.rpc("tiyin_storefront_telegram_bots", { p_business: business, p_app: app });
  if (error || !Array.isArray(data) || !data.some(id => validId(String(id)) && verify(null,
    Buffer.from(id + ":WebAppData\n" + check), productionKey, Buffer.from(signature, "base64url")))) return fail();
  // Use the verified Ed25519 signature as the replay key, not the child-bot
  // HMAC field: a bot operator can recompute or rewrite the latter.
  if (!(await acceptOnce(admin, createHash("sha256").update(Buffer.from(signature,"base64url")).digest("hex")))) return fail();
  const user = JSON.parse(params.get("user") || "null");
  if (!user || user.is_bot || !validId(String(user.id))) return fail();
  return String(user.id);
}

export async function enrollTelegram(admin: SupabaseClient, actor: string, telegram: string) {
  const result = await admin.rpc("tiyin_telegram_enroll", { p_actor: actor, p_telegram: telegram });
  return !result.error && result.data === true;
}

export function exchangeTelegramOtp(type: "magiclink" | "email_change", token_hash: string) {
  const url = process.env.SUPABASE_INTERNAL_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) return fail();
  // Exchanging on the service client would replace its authorization context.
  const client = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  return client.auth.verifyOtp({ type, token_hash });
}

export async function telegramSession(admin: SupabaseClient, telegram: string, create: boolean): Promise<Session> {
  if (!telegramLoginEnabled() || !validId(telegram)) return fail();
  const resolved = await admin.rpc("tiyin_telegram_login_actor", {
    p_telegram: telegram, p_legacy: process.env.TIYIN_ID_TELEGRAM_LEGACY_LOGIN === "1",
  });
  if (resolved.error) return fail();
  let actor = typeof resolved.data === "string" ? resolved.data : "";
  if (!actor && create && process.env.TIYIN_ID_TELEGRAM_REGISTRATION === "1") {
    const existing = await admin.from("profiles").select("id").eq("telegram_id", telegram).limit(1);
    if (existing.error || existing.data?.length) return fail();
    // GoTrue arbitrates duplicate creation on the reserved address. Never use
    // email to discover or adopt an existing UUID after a duplicate error.
    const reserved = `tg_${telegram}@telegram.tiyin.kz`;
    const created = await admin.auth.admin.createUser({ email: reserved, email_confirm: true });
    if (created.error || !created.data.user || created.data.user.email !== reserved) return fail();
    actor = created.data.user.id;
    const profile = await admin.from("profiles").upsert({
      id: actor, email: reserved, role: "client", full_name: "Пользователь Telegram",
    }, { onConflict: "id", ignoreDuplicates: true });
    if (profile.error || !(await enrollTelegram(admin, actor, telegram))) return fail();
  }
  if (!actor) return fail();
  const { data, error } = await admin.auth.admin.getUserById(actor);
  const user = data.user;
  if (error || !user || user.id !== actor || user.is_anonymous || !user.email || !user.email_confirmed_at) return fail();

  const issued = await admin.auth.admin.generateLink({ type: "magiclink", email: user.email });
  if (issued.error || issued.data.user?.id !== actor || !issued.data.properties?.hashed_token) return fail();
  const verified = await exchangeTelegramOtp("magiclink", issued.data.properties.hashed_token);
  if (verified.error || verified.data.session?.user.id !== actor || verified.data.user?.id !== actor) return fail();
  const check = await admin.rpc("tiyin_telegram_login_actor", {
    p_telegram: telegram, p_legacy: process.env.TIYIN_ID_TELEGRAM_LEGACY_LOGIN === "1",
  });
  if (check.error || check.data !== actor) return fail();
  return verified.data.session;
}
