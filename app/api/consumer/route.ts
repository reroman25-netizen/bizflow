import { NextRequest } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { accessJson, uuid } from "@/lib/orderAccess";
import { getEffectiveBonusBalance } from "@/lib/cashback";
import type { Consumer } from "@/lib/consumer";

// A Telegram routing address is not evidence of a verified personal mailbox.
function confirmedContact(user:{email?:string;email_confirmed_at?:string;phone_confirmed_at?:string}){
 return !!(user.phone_confirmed_at || (user.email_confirmed_at && user.email && !user.email.toLowerCase().endsWith("@telegram.tiyin.kz")));
}
function ids(value?: string) {
  return [
    ...new Set(
      (value || "")
        .split(",")
        .map((id) => id.trim().toLowerCase())
        .filter((id) => uuid.test(id)),
    ),
  ];
}
function rows<T>(result: { data: T[] | null; error: unknown }): T[] {
  if (result.error || !result.data) throw Error("Unavailable");
  return result.data;
}

export async function GET(req: NextRequest) {
  try {
    const db = getSupabaseAdmin();
    const auth = req.headers.get("authorization");
    const user = auth?.startsWith("Bearer ")
      ? (await db.auth.getUser(auth.slice(7))).data.user
      : null;
    if (auth !== null && (!user || user.is_anonymous))
      return accessJson({ error: "Войдите повторно" }, 401);
    let listed = ids(process.env.TIYIN_CATALOG_BUSINESS_IDS);
    const mine = new Set<string>();
    const result: Consumer = {
      account: null,
      companies: [],
      items: [],
      popular: [],
      orders: [],
      balances: [],
      chats: [],
    };
    const clients = user
      ? rows(
          await db
            .from("clients")
            .select("business_id,bonus_balance,bonus_expires_at")
            .eq("user_id", user.id),
        )
      : [];
    if (process.env.TIYIN_APP_V1 === "1") {
      const { data, error } = await db.rpc("consumer_v1", {
        op: "read",
        uid: user?.id ?? null,
      });
      if (error || !data) throw Error();
      listed = data.listed;
      if (user) {
        result.verified = confirmedContact(user);
        result.sync = data.settings;
        result.chats = data.chats;
        result.chats.forEach((c) => mine.add(c.business_id));
        result.linked = [];
        for (const link of data.links) {
          result.linked.push(link.business_id);
          if (!clients.some((c) => c.business_id === link.business_id))
            clients.push(link);
        }
      }
    }
    clients.forEach((c) => mine.add(c.business_id));
    if (user) {
      const profile = await db
        .from("profiles")
        .select("full_name")
        .eq("id", user.id)
        .maybeSingle();
      if (profile.error) throw profile.error;
      result.account = {
        id: user.id,
        name:
          profile.data?.full_name ||
          (typeof user.user_metadata?.full_name === "string" &&
            user.user_metadata.full_name) ||
          "Покупатель",
        providers: [...new Set((user.identities ?? []).map(i => i.provider)
          .filter(provider => provider !== "telegram" && !(provider === "email" && user.email?.toLowerCase().endsWith("@telegram.tiyin.kz"))))],
      };
      const grants = rows(
        await db
          .from("order_access_grants")
          .select("business_id,order_id")
          .eq("buyer_id", user.id)
          .contains("actions", ["history"])
          .is("revoked_at", null)
          .order("issued_at", { ascending: false })
          .limit(100),
      );
      const allowed = new Set(
        grants.map((g) => g.business_id + ":" + g.order_id),
      );
      grants.forEach((g) => mine.add(g.business_id));
      if (grants.length)
        result.orders = rows(
          await db
            .from("orders")
            .select(
              "id,business_id,order_code,status,total_price,created_at,delivery_method",
            )
            .in(
              "id",
              grants.map((g) => g.order_id),
            )
            .in("business_id", [...mine])
            .order("created_at", { ascending: false }),
        ).filter((o) => allowed.has(o.business_id + ":" + o.id));
      if (result.sync === undefined) {
        const subject = "user:" + user.id;
        const threads = rows(
          await db
            .from("connect_threads")
            .select("business_id")
            .eq("scope", "customer")
            .eq("subject", subject)
            .order("updated_at", { ascending: false })
            .limit(50),
        );
        const shops = [...new Set(threads.map((t) => String(t.business_id)))];
        for (let i = 0; i < shops.length; i += 5) {
          await Promise.all(
            shops.slice(i, i + 5).map(async (business_id) => {
              mine.add(business_id);
              const replies = rows<{
                scope: string;
                snippet: string;
                unread: number;
                updated_at: string;
              }>(
                await db.rpc("connect_list_threads", {
                  p_business: business_id,
                  p_actor: "customer",
                  p_subject: subject,
                  p_search: null,
                }),
              );
              const last = replies.find((r) => r.scope === "customer");
              if (last)
                result.chats.push({
                  business_id,
                  snippet: last.snippet,
                  unread: Number(last.unread),
                  updated_at: last.updated_at,
                });
            }),
          );
        }
        result.chats.sort((a, b) => b.updated_at.localeCompare(a.updated_at));
      }
    }
    const scope = [...new Set([...listed, ...mine])];
    if (!scope.length) return accessJson(result);
    const businesses = rows(
      await db
        .from("businesses")
        .select("id,name,slug,city,category,logo_url,cashback_expire_days")
        .in("id", scope)
        .eq("is_active", true)
        .order("name"),
    );
    const active = new Map(businesses.map((b) => [b.id, b]));
    result.companies = businesses.map(
      ({ id, name, slug, city, category, logo_url }) => ({
        id,
        name,
        slug,
        city,
        category,
        logo_url,
        listed: listed.includes(id),
        mine: mine.has(id),
      }),
    );
    result.orders = result.orders.filter((o) => active.has(o.business_id));
    result.chats = result.chats.filter((t) => active.has(t.business_id));
    result.balances = clients
      .filter((c) => active.has(c.business_id))
      .map((c) => ({
        business_id: c.business_id,
        amount: getEffectiveBonusBalance({
          bonusBalance: c.bonus_balance,
          bonusExpiresAt: c.bonus_expires_at,
          expireDays: active.get(c.business_id)?.cashback_expire_days,
        }),
      }));
    const publicIds = listed.filter((id) => active.has(id));
    result.popular = ids(process.env.TIYIN_POPULAR_BUSINESS_IDS).filter((id) =>
      publicIds.includes(id),
    );
    if (publicIds.length)
      result.items = rows(
        await db
          .from("products")
          .select("id,business_id,name,category,price,old_price,item_type")
          .in("business_id", publicIds)
          .eq("is_available", true)
          .order("name")
          .limit(1000),
      );
    return accessJson(result);
  } catch {
    return accessJson({ error: "Не удалось загрузить TIYIN" }, 503);
  }
}

import { randomBytes } from "node:crypto";
import { hashAccess } from "@/lib/orderAccess";
import { widgets } from "@/lib/consumer";

function validList(v: unknown, valid: (value: string) => boolean) {
  return (
    Array.isArray(v) &&
    v.length <= 250 &&
    v.every((x) => typeof x === "string" && valid(x))
  );
}
export async function POST(req: NextRequest) {
  const invalid = () => accessJson({ error: "Проверьте данные" }, 400);
  if (process.env.TIYIN_APP_V1 !== "1") return accessJson({}, 404);
  try {
    const bearer = req.headers.get("authorization");
    if (!bearer?.startsWith("Bearer ")) return accessJson({}, 401);
    if (
      !req.headers.get("content-type")?.startsWith("application/json") ||
      req.headers.get("sec-fetch-site") === "cross-site"
    )
      return invalid();
    const reader = req.body?.getReader();
    if (!reader) return invalid();
    const chunks: Uint8Array[] = [];
    let bytes = 0;
    for (;;) {
      const part = await reader.read();
      if (part.done) break;
      bytes += part.value.length;
      if (bytes > 24000) {
        await reader.cancel();
        return accessJson({}, 413);
      }
      chunks.push(part.value);
    }
    const input = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    if (!input || typeof input !== "object") return invalid();
    const { op, shop, client, code, published, rev, prefs } = input;
    if (
      ![
        "save",
        "issue",
        "confirm",
        "unlink",
        "publish",
        "status",
        "remove",
      ].includes(op)
    )
      return invalid();
    const db = getSupabaseAdmin();
    const {
      data: { user },
    } = await db.auth.getUser(bearer.slice(7));
    if (!user || user.is_anonymous) return accessJson({}, 401);
    const args: Record<string, unknown> = { uid: user.id, op };
    let secret;
    if (op === "save") {
      if (
        !Number.isSafeInteger(rev) ||
        rev < 0 ||
        !prefs ||
        typeof prefs.city !== "string" ||
        prefs.city.length > 100 ||
        !validList(prefs.favorites, (x) => uuid.test(x)) ||
        !validList(prefs.hidden, (x) => Object.hasOwn(widgets, x)) ||
        !validList(prefs.layout, (x) => Object.hasOwn(widgets, x)) ||
        typeof prefs.alerts !== "boolean" ||
        typeof prefs.remember !== "boolean"
      )
        return invalid();
      const { city, favorites, layout, hidden, alerts, remember } = prefs;
      args.payload = JSON.stringify({
        rev,
        prefs: { city, favorites, layout, hidden, alerts, remember },
      });
    } else {
      if (typeof shop !== "string" || !uuid.test(shop)) return invalid();
      args.shop_id = shop;
      if (client != null || op === "confirm" || op === "remove") {
        if (typeof client !== "string" || !uuid.test(client)) return invalid();
        args.customer = client;
      }
      if (op === "publish") {
        if (typeof published !== "boolean") return invalid();
        args.payload = String(published);
      }
      if (op === "issue") {
        if (!confirmedContact(user))
          return accessJson({}, 403);
        secret = randomBytes(16).toString("hex");
        args.hash_code = hashAccess(secret);
      }
      if (op === "confirm") {
        if (typeof code !== "string" || !/^([a-f0-9]{32})$/.test(code))
          return invalid();
        args.hash_code = hashAccess(code);
      }
    }
    const { data, error } = await db.rpc("consumer_v1", args);
    if (error) throw error;
    return data ? accessJson({ ...data, code: secret }) : accessJson({}, 409);
  } catch (error) {
    if (error instanceof SyntaxError) return invalid();
    return accessJson({}, 503);
  }
}
