import crypto from "crypto";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";

export interface WebPushPayload {
  title: string;
  body: string;
  url?: string;
  tag?: string;
}

interface StoredVapidKeys {
  publicKey: string;
  privateJwk: crypto.JsonWebKey;
}

let cachedVapid: StoredVapidKeys | null = null;

function base64UrlEncode(buf: Buffer): string {
  return buf
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

function base64UrlDecode(str: string): Buffer {
  const normalized = str.replace(/-/g, "+").replace(/_/g, "/");
  const pad = normalized.length % 4 === 0 ? "" : "=".repeat(4 - (normalized.length % 4));
  return Buffer.from(normalized + pad, "base64");
}

export async function getOrCreateVapidKeys(): Promise<StoredVapidKeys> {
  if (cachedVapid) return cachedVapid;

  const envPub = (process.env.VAPID_PUBLIC_KEY || "").trim();
  const envPriv = (process.env.VAPID_PRIVATE_KEY || "").trim();
  if (envPub && envPriv) {
    const pubBytes = base64UrlDecode(envPub);
    if (pubBytes.length === 65 && pubBytes[0] === 0x04) {
      const x = base64UrlEncode(pubBytes.subarray(1, 33));
      const y = base64UrlEncode(pubBytes.subarray(33, 65));
      cachedVapid = {
        publicKey: envPub,
        privateJwk: {
          kty: "EC",
          crv: "P-256",
          x,
          y,
          d: envPriv,
        },
      };
      return cachedVapid;
    }
  }

  const admin = getSupabaseAdmin();
  const { data: existing } = await admin
    .from("tiyin_push_vapid")
    .select("public_key, private_jwk")
    .eq("id", "default")
    .maybeSingle();

  if (existing?.public_key && existing?.private_jwk) {
    cachedVapid = {
      publicKey: String(existing.public_key),
      privateJwk: existing.private_jwk as crypto.JsonWebKey,
    };
    return cachedVapid;
  }

  // Генерируем пару ключей P-256 автоматически при первом запуске
  const { privateKey } = crypto.generateKeyPairSync("ec", {
    namedCurve: "prime256v1",
  });
  const jwk = privateKey.export({ format: "jwk" }) as crypto.JsonWebKey;
  const xBuf = base64UrlDecode(String(jwk.x || ""));
  const yBuf = base64UrlDecode(String(jwk.y || ""));
  const uncompressedPub = Buffer.concat([Buffer.from([0x04]), xBuf, yBuf]);
  const publicKey = base64UrlEncode(uncompressedPub);

  await admin.from("tiyin_push_vapid").upsert(
    {
      id: "default",
      public_key: publicKey,
      private_jwk: jwk,
    },
    { onConflict: "id" }
  );

  cachedVapid = { publicKey, privateJwk: jwk };
  return cachedVapid;
}

function buildVapidAuthHeader(
  endpoint: string,
  vapid: StoredVapidKeys
): string {
  const urlObj = new URL(endpoint);
  const audience = `${urlObj.protocol}//${urlObj.host}`;
  const exp = Math.floor(Date.now() / 1000) + 12 * 3600;

  const headerB64 = base64UrlEncode(
    Buffer.from(JSON.stringify({ typ: "JWT", alg: "ES256" }), "utf8")
  );
  const payloadB64 = base64UrlEncode(
    Buffer.from(
      JSON.stringify({
        aud: audience,
        exp,
        sub: "mailto:support@tiyin.kz",
      }),
      "utf8"
    )
  );

  const unsignedToken = `${headerB64}.${payloadB64}`;
  const keyObj = crypto.createPrivateKey({
    key: vapid.privateJwk,
    format: "jwk",
  });

  const sigBuffer = crypto.sign("sha256", Buffer.from(unsignedToken, "utf8"), {
    key: keyObj,
    dsaEncoding: "ieee-p1363",
  });

  const jwt = `${unsignedToken}.${base64UrlEncode(sigBuffer)}`;
  return `vapid t=${jwt}, k=${vapid.publicKey}`;
}

function encryptAes128GcmPayload(
  payloadText: string,
  p256dhBase64Url: string,
  authBase64Url: string
): Buffer {
  const uaPublic = base64UrlDecode(p256dhBase64Url);
  const authSecret = base64UrlDecode(authBase64Url);

  const ecdh = crypto.createECDH("prime256v1");
  ecdh.generateKeys();
  const asPublic = ecdh.getPublicKey();
  const ecdhSecret = ecdh.computeSecret(uaPublic);

  const salt = crypto.randomBytes(16);

  const keyInfo = Buffer.concat([
    Buffer.from("WebPush: info\0", "utf8"),
    uaPublic,
    asPublic,
  ]);
  const ikm = Buffer.from(
    crypto.hkdfSync("sha256", ecdhSecret, authSecret, keyInfo, 32)
  );

  const cekInfo = Buffer.from("Content-Encoding: aes128gcm\0", "utf8");
  const cek = Buffer.from(crypto.hkdfSync("sha256", ikm, salt, cekInfo, 16));

  const nonceInfo = Buffer.from("Content-Encoding: nonce\0", "utf8");
  const nonce = Buffer.from(crypto.hkdfSync("sha256", ikm, salt, nonceInfo, 12));

  const plaintext = Buffer.concat([
    Buffer.from(payloadText, "utf8"),
    Buffer.from([0x02]),
  ]);

  const cipher = crypto.createCipheriv("aes-128-gcm", cek, nonce);
  const encrypted = Buffer.concat([
    cipher.update(plaintext),
    cipher.final(),
    cipher.getAuthTag(),
  ]);

  const recordSizeBuf = Buffer.alloc(4);
  recordSizeBuf.writeUInt32BE(4096, 0);
  const idLenBuf = Buffer.from([asPublic.length]);

  return Buffer.concat([salt, recordSizeBuf, idLenBuf, asPublic, encrypted]);
}

export async function sendSingleWebPush(
  subscription: {
    id?: string;
    endpoint: string;
    p256dh: string;
    auth: string;
  },
  payload: WebPushPayload,
  signal?: AbortSignal,
  connect = false
): Promise<{ ok: boolean; status: number }> {
  try {
    const vapid = await getOrCreateVapidKeys();
    const bodyBuffer = encryptAes128GcmPayload(
      JSON.stringify(payload),
      subscription.p256dh,
      subscription.auth
    );
    const authHeader = buildVapidAuthHeader(subscription.endpoint, vapid);

    const res = await fetch(subscription.endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/octet-stream",
        "Content-Encoding": "aes128gcm",
        "Content-Length": String(bodyBuffer.length),
        TTL: "86400",
        Urgency: "high",
        Authorization: authHeader,
      },
      body: new Uint8Array(bodyBuffer),
      cache: "no-store",
      signal,
      ...(connect ? { redirect: "error" as const } : {}),
    });

    if (!connect && (res.status === 404 || res.status === 410)) {
      const admin = getSupabaseAdmin();
      await admin
        .from("push_subscriptions")
        .delete()
        .eq("endpoint", subscription.endpoint);
    }

    return { ok: res.ok, status: res.status };
  } catch {
    return { ok: false, status: 500 };
  }
}

export async function sendPushToBusiness(
  businessId: string,
  payload: WebPushPayload,
  signal?: AbortSignal
): Promise<{ sentCount: number; total: number }> {
  if (!businessId) return { sentCount: 0, total: 0 };

  try {
    const admin = getSupabaseAdmin();
    const { data: subs, error } = await admin
      .from("push_subscriptions")
      .select("id, endpoint, p256dh, auth")
      .eq("business_id", businessId);

    if (error || !Array.isArray(subs) || subs.length === 0) {
      return { sentCount: 0, total: 0 };
    }

    const results = await Promise.allSettled(
      subs.map((sub) =>
        sendSingleWebPush(
          {
            id: sub.id,
            endpoint: sub.endpoint,
            p256dh: sub.p256dh,
            auth: sub.auth,
          },
          payload,
          signal
        )
      )
    );

    let sentCount = 0;
    for (const r of results) {
      if (r.status === "fulfilled" && r.value.ok) {
        sentCount++;
      }
    }

    return { sentCount, total: subs.length };
  } catch {
    return { sentCount: 0, total: 0 };
  }
}
