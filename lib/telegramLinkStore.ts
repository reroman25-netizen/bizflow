import { createHmac, randomBytes, randomInt } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";

export type Intent = "link" | "login" | "register";
const validIntent = (intent: Intent, subject: string | null) => intent === "link" ? Boolean(subject) :
  (intent === "login" || intent === "register") && subject === null && process.env.TIYIN_ID_TELEGRAM_LOGIN === "1";
function mac(...parts: string[]) {
  const key = process.env.TIYIN_ID_OTP_SECRET;
  if (!key || Buffer.byteLength(key) < 32) throw Error("Identity unavailable");
  return createHmac("sha256", key).update(JSON.stringify(parts)).digest("hex");
}
async function perform(
  db: SupabaseClient,
  op: string,
  id: string,
  fields: Record<string, string | null> = {},
) {
  const { data, error } = await db.rpc("tiyin_identity_challenge", {
    op,
    key_id: mac("operation", id),
    intent: null,
    subject: null,
    binding: null,
    tg: null,
    digest: null,
    ...fields,
  });
  if (error) throw Error("Identity unavailable");
  return typeof data === "string" ? data : null;
}
export async function start(
  db: SupabaseClient,
  intent: Intent,
  subject: string | null,
  scope = "",
) {
  if (!validIntent(intent, subject)) return null;
  const id = randomBytes(24).toString("hex"),
    secret = randomBytes(32).toString("hex");
  if (
    (await perform(db, "start", id, {
      intent,
      subject,
      binding: mac("browser", id, secret + scope),
    })) !== "ok"
  )
    return null;
  return { id, secret };
}
export async function issue(db: SupabaseClient, id: string, tg: string) {
  const code = String(randomInt(100000, 1000000));
  const purpose = await perform(db, "issue", id, {
    tg,
    digest: mac("code", id, code),
  });
  return purpose === "link" || (process.env.TIYIN_ID_TELEGRAM_LOGIN === "1" &&
    (purpose === "login" || purpose === "register")) ? { code, purpose } : null;
}
export function consume(
  db: SupabaseClient,
  intent: Intent,
  subject: string | null,
  id: string,
  secret: string,
  code: string,
  scope = "",
) {
  if (
    !validIntent(intent, subject) ||
    !/^[0-9a-f]{48}$/.test(id) ||
    !/^[0-9a-f]{64}$/.test(secret) ||
    !/^\d{6}$/.test(code)
  )
    return null;
  return perform(db, "consume", id, {
    intent,
    subject,
    binding: mac("browser", id, secret + scope),
    digest: mac("code", id, code),
  });
}
export async function acceptOnce(db: SupabaseClient, hash: string) {
  return (
    /^[\da-f]{64}$/i.test(hash) &&
    (await perform(db, "replay", "signed:" + hash.toLowerCase())) === "ok"
  );
}
