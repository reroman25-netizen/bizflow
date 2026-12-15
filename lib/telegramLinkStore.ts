import { createHmac } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";

function mac(...parts: string[]) {
  const key = process.env.TIYIN_ID_OTP_SECRET;
  if (!key || Buffer.byteLength(key) < 32) throw Error("Identity unavailable");
  return createHmac("sha256", key).update(JSON.stringify(parts)).digest("hex");
}
export async function acceptOnce(db: SupabaseClient, hash: string) {
  if (!/^[\da-f]{64}$/i.test(hash)) return false;
  const { data, error } = await db.rpc("tiyin_identity_challenge", {
    op: "replay",
    key_id: mac("operation", "signed:" + hash.toLowerCase()),
    intent: null,
    subject: null,
    binding: null,
    tg: null,
    digest: null,
  });
  if (error) throw Error("Identity unavailable");
  return data === "ok";
}
