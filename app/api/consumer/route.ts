import { NextRequest } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { accessJson, uuid } from "@/lib/orderAccess";
import { getEffectiveBonusBalance } from "@/lib/cashback";
import type { Consumer } from "@/lib/consumer";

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
    if (auth !== null && !user)
      return accessJson({ error: "Войдите повторно" }, 401);
    const listed = ids(process.env.TIYIN_CATALOG_BUSINESS_IDS);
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
    clients.forEach((c) => mine.add(c.business_id));
    if (user) {
      const profile = await db
        .from("profiles")
        .select("full_name,telegram_id")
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
        providers: [
          ...new Set([
            ...(user.identities?.map((i) => i.provider) ?? []),
            ...(profile.data?.telegram_id ? ["telegram"] : []),
          ]),
        ],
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
