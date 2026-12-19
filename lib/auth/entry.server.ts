import { createHash, randomBytes } from "node:crypto";
import { isolatedAuth, type Space } from "./session.server";
import type { SupabaseClient } from "@supabase/supabase-js";
const random = () => randomBytes(32).toString("base64url");
const sha = (s: string) => createHash("sha256").update(s).digest("base64url");
const fail = (): never => {
  throw Error("Login refused");
};
const base = "http://127.0.0.1:18995";
async function auth(path: string, body: object) {
  const res = await fetch(base + path, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
    redirect: "error",
  });
  if (!res.ok) fail();
  return res.json();
}
type Attempt = {
  until: number;
  key: string;
  cookie: string;
  email?: string;
  pin?: string;
  verifier?: string;
  busy: boolean;
  tries: number;
};
// Single disposable process. Restart discards all pending attempts.
export function entries(
  origin: string,
  db: Pick<SupabaseClient, "rpc">,
  routes: Map<string, Space | { scope: "os"; businessId: null }>,
  google = false,
  createFixture?: (
    actor: string,
    fields: Record<string, string>,
  ) => Promise<void>,
) {
  const attempts = new Map<string, Attempt>(),
    sending = new Set<string>(),
    last = new Map<string, number>();
  const route = (key: string) => "/auth43/" + key;
  const current = (key: string) =>
    isolatedAuth(db, origin, routes.get(key) ?? fail(), true);
  function read(req: Request, key: string, state: string) {
    const a = attempts.get(state);
    if (
      !a ||
      a.key !== key ||
      a.until <= Date.now() ||
      a.busy ||
      !req.headers.get("cookie")?.split(/;\s*/).includes(a.cookie)
    )
      return fail();
    return a;
  }
  function validate(req: Request) {
    if (
      process.env.NODE_ENV !== "test" ||
      process.env.TIYIN_AUTH42 !== "isolated" ||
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
    const svc = current(key);
    if (new URL(req.url).pathname !== route(key) + "/" + action) fail();
    const reply = (data: object, headers?: Headers) =>
      Response.json(data, { headers });
    if (action === "start" || action === "google") {
      const now = Date.now();
      for (const [k, a] of attempts) if (a.until <= now) attempts.delete(k);
      for (const [k, t] of last) if (t < now - 60000) last.delete(k);
      if (attempts.size >= 100 || last.size >= 100) fail();
      const state = random(),
        cookie = "__Host-entry-" + key + "=" + random();
      const a: Attempt = {
        cookie,
        key,
        until: now + 180000,
        tries: 0,
        busy: false,
      };
      const h = new Headers({
        "Set-Cookie":
          cookie + "; Secure; Path=/; HttpOnly; SameSite=Lax; Max-Age=180",
      });
      if (action === "google") {
        if (!google) fail();
        a.verifier = random();
        const url = new URL(base + "/authorize");
        url.search = new URLSearchParams({
          provider: "google",
          redirect_to: origin + route(key) + "?state=" + state,
          code_challenge: sha(a.verifier),
          code_challenge_method: "s256",
        }).toString();
        const r = await fetch(url, { redirect: "manual" });
        const next = new URL(r.headers.get("location") ?? fail());
        if (
          next.origin !== "https://accounts.google.com" ||
          !next.searchParams.get("state")
        )
          fail();
        attempts.set(state, a);
        return reply({ next: next.href }, h);
      }
      const email = args.email?.toLowerCase();
      if (
        !/^[a-z0-9]{1,24}@example\.org$/.test(email) ||
        sending.has(email) ||
        (last.get(email) ?? 0) > now - 1500
      )
        fail();
      sending.add(email);
      last.set(email, now);
      try {
        await auth("/otp", { email, create_user: true });
        // Test mailbox only. Never read a real mailbox or accept arbitrary domains.
        const r = await fetch("http://127.0.0.1:18126/" + email, {
          redirect: "error",
        });
        const pin = await r.text();
        if (!r.ok || !/^\d{6}$/.test(pin)) fail();
        for (const [k, old] of attempts)
          if (old.email === email) attempts.delete(k);
        a.email = email;
        a.pin = sha(state + pin);
        attempts.set(state, a);
        return reply({ state, testCode: pin }, h);
      } finally {
        sending.delete(email);
      }
    }
    if (action === "finish") {
      const a = read(req, key, args.state);
      a.busy = true;
      if (
        a.email &&
        (!/^\d{6}$/.test(args.code) || sha(args.state + args.code) !== a.pin)
      ) {
        if (++a.tries >= 5) attempts.delete(args.state);
        a.busy = false;
        return fail();
      }
      attempts.delete(args.state);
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
      return reply({ ok: true }, out.headers);
    }
    if (action === "logout") {
      const out = await svc.logout(req);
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
