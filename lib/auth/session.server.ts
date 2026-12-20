import { createHash, randomBytes } from "node:crypto";
import type { SupabaseClient, Session } from "@supabase/supabase-js";

export type Space =
  | { scope: "os"; businessId: string }
  | { scope: "consumer" }
  | { scope: "storefront"; businessId: string; appId: string };

type Operation = "issue" | "check" | "rotate" | "logout";
const hash = (s: string) => createHash("sha256").update(s).digest("hex");
const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
const deny = (): never => {
  throw new Error("Session denied");
};

// Construct once per trusted server route. Never source space/origin from the body.
// The callback must complete a new, browser- and space-bound OTP/PKCE exchange
// server-side. Never pass a client session, cached session or recovery result.
export function isolatedAuth(
  db: Pick<SupabaseClient, "rpc">,
  origin: string,
  space: Space | { scope: "os"; businessId: null },
  preview43 = false,
  storefrontHost = false,
) {
  const scope = space.scope;
  const biz = scope === "consumer" ? null : space.businessId;
  const app = scope === "storefront" ? space.appId : null;
  if (
    new URL(origin).origin !== origin ||
    !origin.startsWith("https://") ||
    (scope !== "consumer" &&
      !(preview43 && scope === "os" && biz === null) &&
      !uuid.test(biz ?? "")) ||
    (scope === "storefront" && !uuid.test(app ?? ""))
  )
    deny();
  const cookie =
    (preview43 ? "__Host-t43-" : "__Host-t42-") +
    scope +
    (app ? "-" + app : "");
  async function run(
    req: Request,
    op: Operation | "access" | "buyer",
    confirm?: () => Promise<Session>,
    target?: { action: string; id: string },
  ) {
    if (
      (storefrontHost
        ? !preview43 ||
          scope !== "storefront" ||
          process.env.TIYIN_APPS_ORIGIN !== origin ||
          process.env.TIYIN_APPS_AUTH !== "1"
        : process.env.NODE_ENV !== "test" ||
          process.env.TIYIN_AUTH42 !== "isolated") ||
      new URL(req.url).origin !== origin ||
      req.headers.has("authorization")
    )
      deny();
    // All operations, including context reads, deliberately require same-origin POST.
    if (
      req.method !== "POST" ||
      req.headers.get("origin") !== origin ||
      req.headers.get("x-tiyin-csrf") !== "1" ||
      (req.headers.has("sec-fetch-site") &&
        req.headers.get("sec-fetch-site") !== "same-origin")
    )
      deny();
    const matches = (req.headers.get("cookie") ?? "")
      .split(";")
      .map((x) => x.trim())
      .filter((x) => x.startsWith(cookie + "="));
    const token = matches[0]?.slice(cookie.length + 1);
    if (
      op !== "issue" &&
      (matches.length !== 1 || !token || !/^[a-f0-9]{64}$/.test(token))
    )
      deny();
    const fresh =
      op === "rotate" || op === "issue"
        ? randomBytes(32).toString("hex")
        : null;
    let proof = null,
      actor = null;
    if (op === "issue") {
      const session = await confirm!();
      // Validated again via auth.sessions in the database. Decode only the direct
      // response of the trusted server exchange, never an inbound JWT.
      const claims = JSON.parse(
        Buffer.from(session.access_token.split(".")[1], "base64url").toString(),
      );
      actor = session.user.id;
      proof = claims.session_id;
      if (
        !uuid.test(actor) ||
        claims.sub !== actor ||
        !uuid.test(proof) ||
        !claims.amr?.some((m: { method: string }) =>
          ["otp", "oauth"].includes(m.method),
        )
      )
        deny();
    }
    if (op === "buyer") {
      if (
        !preview43 ||
        scope !== "storefront" ||
        !target ||
        !token ||
        (target.action === "order"
          ? !uuid.test(target.id)
          : !["link", "overview"].includes(target.action) || target.id !== "")
      )
        return deny();
      const { data, error } = await db.rpc("tiyin_buyer44", {
        space: scope,
        biz,
        app,
        digest_in: hash(token),
        operation: target.action,
        order_key: target.id || null,
      });
      if (error || !data) return deny();
      const headers = new Headers({ "Cache-Control": "private, no-store" });
      if (data.state === "reauthenticate")
        headers.set(
          "Set-Cookie",
          cookie + "=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0",
        );
      return { context: data, headers };
    }
    if (op === "access") {
      if (!preview43 || !target || !uuid.test(target.id) || !token)
        return deny();
      const { data, error } = await db.rpc("tiyin_access", {
        space: scope,
        biz,
        app,
        digest_in: hash(token),
        action_name: target.action,
        object_id: target.id,
      });
      if (error || !data) return deny();
      return {
        context: data,
        headers: new Headers({ "Cache-Control": "private, no-store" }),
      };
    }
    const { data, error } = await db.rpc(
      preview43 ? "tiyin_auth43" : "tiyin_auth42",
      {
        op,
        space: scope,
        biz,
        app,
        digest_in: op !== "issue" && token ? hash(token) : null,
        digest_out: fresh ? hash(fresh) : null,
        subject_id: actor,
        proof,
      },
    );
    if (error || !data) return deny();
    const headers = new Headers({ "Cache-Control": "private, no-store" });
    if (fresh || op === "logout") {
      const ttl = fresh
        ? Math.min(
            1800,
            Math.floor((Date.parse(data.expiresAt) - Date.now()) / 1000),
          )
        : 0;
      if (fresh && !(ttl > 0)) deny();
      headers.set(
        "Set-Cookie",
        cookie +
          "=" +
          (fresh ?? "") +
          "; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=" +
          ttl,
      );
    }
    // Context stays on the server. Only forward the headers.
    return { context: data, headers };
  }
  return {
    buyer: (req: Request, action: string, id = "") =>
      run(req, "buyer", undefined, { action, id }),
    access: async (req: Request, action: string, id: string) =>
      (await run(req, "access", undefined, { action, id })).context,
    issue: (req: Request, confirm: () => Promise<Session>) =>
      run(req, "issue", confirm),
    authorize: (req: Request) => run(req, "check"),
    rotate: (req: Request) => run(req, "rotate"),
    logout: (req: Request) => run(req, "logout"),
  };
}
