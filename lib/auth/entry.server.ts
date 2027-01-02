import { getEffectiveBonusBalance } from "@/lib/cashback";
import { createHash, randomBytes } from "node:crypto";
import { isolatedAuth, type Space } from "./session.server";
import type { SupabaseClient } from "@supabase/supabase-js";
const random = () => randomBytes(32).toString("base64url");
const sha = (s: string) => createHash("sha256").update(s).digest("base64url");
const fail = (): never => {
  throw Error("Login refused");
};
function transport(base: string, apiKey?: string) {
  return async function auth(path: string, body: object) {
    const res = await fetch(base + path, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...(apiKey ? { apikey: apiKey } : {}),
      },
      body: JSON.stringify(body),
      redirect: "error",
    });
    if (!res.ok) fail();
    return res.json();
  };
}
export function entries(
  origin: string,
  db: Pick<SupabaseClient, "rpc">,
  routes: Map<string, Space | { scope: "os"; businessId: null }>,
  google = false,
  createFixture?: (
    actor: string,
    fields: Record<string, string>,
  ) => Promise<void>,
  host?: { url: string; key: string },
) {
  const base = host?.url ?? "http://127.0.0.1:18995";
  const auth = transport(base, host?.key);
  const route = (key: string) => (host ? "/apps/" : "/auth43/") + key;
  const current = (key: string) =>
    isolatedAuth(db, origin, routes.get(key) ?? fail(), true, !!host);
  function validate(req: Request) {
    if (
      (host
        ? process.env.TIYIN_APPS_ORIGIN !== origin ||
          process.env.TIYIN_APPS_AUTH !== "1" ||
          !host.key
        : process.env.NODE_ENV !== "test" ||
          process.env.TIYIN_AUTH42 !== "isolated") ||
      req.headers.has("authorization") ||
      req.method !== "POST" ||
      req.headers.get("origin") !== origin ||
      req.headers.get("x-tiyin-csrf") !== "1" ||
      new URL(req.url).origin !== origin ||
      (req.headers.has("sec-fetch-site") &&
        req.headers.get("sec-fetch-site") !== "same-origin")
    )
      fail();
  }
  return async (
    req: Request,
    key: string,
    action: string,
    args: Record<string, string>,
  ) => {
    validate(req);
    if (host && routes.get(key)?.scope !== "storefront") fail();
    const svc = current(key);
    if (new URL(req.url).pathname !== route(key) + "/" + action) fail();
    async function attempt(
      cmd: string,
      state: string,
      cookie: string,
      address: string | null = null,
      verifier_in: string | null = null,
      pin: string | null = null,
    ) {
      const { data, error } = await db.rpc("tiyin_attempt", {
        cmd,
        ticket: sha(state),
        browser_key: sha(cookie),
        destination: sha(origin + route(key) + JSON.stringify(routes.get(key))),
        address,
        verifier_in,
        pin,
      });
      if (error || !data) return fail();
      return data;
    }
    const reply = (data: object, headers?: Headers) =>
      Response.json(data, { headers });
    if (host && ["telegram-start", "telegram", "telegram-link-start", "telegram-link"].includes(action)) {
      const { beginTelegramLogin, telegramCookie, telegramCodeActor, storefrontTelegramActor,
        telegramSession, enrollTelegram, telegramLoginEnabled } = await import("./telegram.server");
      if (!telegramLoginEnabled()) return fail();
      const admin = db as SupabaseClient;
      const space = routes.get(key);
      if (space?.scope !== "storefront") return fail();
      const prefix = telegramCookie(key) + "=";
      const cookies = (req.headers.get("cookie") ?? "").split(/;\s*/).filter(value => value.startsWith(prefix));
      const cookie = cookies.length === 1 ? cookies[0].slice(prefix.length) : "";
      const clear = prefix + "; Secure; Path=/; HttpOnly; SameSite=Strict; Max-Age=0";
      if (action === "telegram-start") {
        const open = await beginTelegramLogin(admin, "login", key);
        return reply({ id: open.id, url: open.url },
          new Headers({ "Set-Cookie": open.cookie, "Cache-Control": "private, no-store" }));
      }
      if (action === "telegram") {
        const owner = args.initData
          ? await storefrontTelegramActor(admin, space.businessId, key, args.initData)
          : await telegramCodeActor(admin, { ...args, action: "login" }, cookie, key);
        const result = await svc.issue(req, () => telegramSession(admin, owner, false));
        result.headers.append("Set-Cookie", clear);
        return reply({ ok: true }, result.headers);
      }

      const { context } = await svc.authorize(req);
      const { start, consume } = await import("@/lib/telegramLinkStore");
      if (action === "telegram-link-start") {
        const name = process.env.NEXT_PUBLIC_TELEGRAM_BOT_USERNAME?.replace(/^@/, "");
        if (!name || !/^\w{5,32}$/.test(name)) return fail();
        const open = await start(admin, "link", context.actor, key);
        if (!open) return fail();
        return reply({ id: open.id, url: "https://t.me/" + name + "?start=id_" + open.id },
          new Headers({ "Set-Cookie": prefix + open.secret + "; Secure; Path=/; HttpOnly; SameSite=Strict; Max-Age=180",
            "Cache-Control": "private, no-store" }));
      }
      const telegram = await consume(admin, "link", context.actor, args.id, cookie, args.code, key);
      if (!telegram || !(await enrollTelegram(admin, context.actor, telegram))) return fail();
      return reply({ ok: true }, new Headers({ "Set-Cookie": clear, "Cache-Control": "private, no-store" }));
    }
    if (action === "start" || action === "google") {
      const state = random(),
        cookie = "__Host-entry-" + key + "=" + random();
      const h = new Headers({
        "Set-Cookie":
          cookie + "; Secure; Path=/; HttpOnly; SameSite=Lax; Max-Age=180",
      });
      if (action === "google") {
        if (!google) fail();
        const verifier = random();
        await attempt("reserve", state, cookie, null, verifier);
        const url = new URL(base + "/authorize");
        url.search = new URLSearchParams({
          provider: "google",
          redirect_to: origin + route(key) + "?state=" + state,
          code_challenge: sha(verifier),
          code_challenge_method: "s256",
        }).toString();
        const r = await fetch(url, {
          redirect: "manual",
          headers: host ? { apikey: host.key } : {},
        });
        const next = new URL(r.headers.get("location") ?? fail());
        if (
          next.origin !== "https://accounts.google.com" ||
          !next.searchParams.get("state")
        )
          fail();

        return reply({ next: next.href }, h);
      }
      const email = args.email?.toLowerCase();
      if (
        host
          ? !email ||
            email.length > 254 ||
            !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
          : !/^[a-z0-9]{1,24}@example\.org$/.test(email)
      )
        fail();
      await attempt("reserve", state, cookie, email);
      await auth("/otp", { email, create_user: true });
      // Hosted GoTrue alone verifies the secret. Bind a single verification
      // attempt to the browser and app, consuming it even on a wrong code.
      if (host) {
        await attempt("ready", state, cookie, email, null, sha(state + cookie));
        return reply({ state }, h);
      }
      // Test mailbox only. Never read a real mailbox or accept arbitrary domains.
      const r = await fetch("http://127.0.0.1:18126/" + email, {
        redirect: "error",
      });
      const pin = await r.text();
      if (!r.ok || !/^\d{6}$/.test(pin)) fail();
      await attempt("ready", state, cookie, email, null, sha(state + pin));
      return reply({ state, testCode: pin }, h);
    }
    if (action === "finish") {
      const cookies = req.headers
        .get("cookie")
        ?.split(/;\s*/)
        .filter((x) => x.startsWith("__Host-entry-" + key + "="));
      if (
        !cookies ||
        cookies.length !== 1 ||
        !/^[-_a-zA-Z0-9]{43}$/.test(args.state) ||
        typeof args.code !== "string"
      )
        return fail();
      const a = await attempt(
        "claim",
        args.state,
        cookies[0],
        null,
        null,
        sha(args.state + (host ? cookies[0] : args.code)),
      );
      const out = await svc.issue(req, async () => {
        const s = a.email
          ? await auth("/verify", {
              type: "email",
              email: a.email,
              token: args.code,
            })
          : await auth("/token?grant_type=pkce", {
              auth_code: args.code,
              code_verifier: a.verifier,
            });
        if (
          !s.user?.email_confirmed_at ||
          (a.email
            ? s.user.email !== a.email
            : s.user.app_metadata?.provider !== "google")
        )
          fail();
        return s;
      });
      return reply({ ok: true }, out.headers);
    }
    if (action === "buyer" && (host || process.env.AUTH44 === "1")) {
      if (
        Object.keys(args).sort().join(",") !==
        (args.operation === "order" ? "id,operation" : "operation")
      )
        return fail();
      const out = await svc.buyer(req, args.operation, args.id);
      const wallet = out.context.wallet;
      if (wallet)
        wallet.balance = getEffectiveBonusBalance({
          bonusBalance: wallet.balance,
          bonusExpiresAt: wallet.expiresAt,
          expireDays: wallet.expireDays,
        });
      return reply(out.context, out.headers);
    }
    if (action === "access") {
      if (Object.keys(args).sort().join(",") !== "action,id") return fail();
      return reply(await svc.access(req, args.action, args.id));
    }
    if (action === "business") {
      const { context } = await svc.authorize(req);
      if (
        !createFixture ||
        context.scope !== "os" ||
        context.businessId !== null
      )
        return fail();
      await createFixture(context.actor, args);
      const out = await svc.logout(req);
      out.headers.append(
        "Set-Cookie",
        "__Host-entry-" +
          key +
          "=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0",
      );
      return reply({ ok: true }, out.headers);
    }
    if (action === "logout") {
      const out = await svc.logout(req);
      out.headers.append(
        "Set-Cookie",
        "__Host-entry-" +
          key +
          "=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0",
      );
      return reply({ ok: true }, out.headers);
    }
    if (action !== "check" && action !== "rotate") return fail();
    const out = await (action === "rotate"
      ? svc.rotate(req)
      : svc.authorize(req));
    const c = out.context;
    return reply(
      {
        status:
          c.scope === "os"
            ? c.businessId
              ? "owner"
              : "onboarding"
            : c.scope === "consumer"
              ? "customer"
              : c.clientId
                ? "registered"
                : "pending",
        expires: c.expiresAt,
      },
      out.headers,
    );
  };
}
