import { safeTarget } from "./identityDestination";

export const center = "https://id.tiyin.kz";
const app = "https://app.tiyin.kz",
  business = "https://tiyin.kz";
const clients = new Map([
  [app, process.env.NEXT_PUBLIC_TIYIN_APP_CLIENT_ID],
  [business, process.env.NEXT_PUBLIC_TIYIN_WEB_CLIENT_ID],
]);
const callback = "/auth/sso";
const base = process.env.NEXT_PUBLIC_SUPABASE_URL + "/auth/v1";
const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "";
const pending = "tiyin:oauth:pending";
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
export function enabled() {
  const a = clients.get(app),
    b = clients.get(business);
  return (
    process.env.NEXT_PUBLIC_TIYIN_SSO === "1" &&
    base.startsWith("https://") &&
    !!key &&
    !!a &&
    !!b &&
    uuid.test(a) &&
    uuid.test(b) &&
    a !== b
  );
}
export function serviceClient() {
  return enabled() && typeof location !== "undefined"
    ? clients.get(location.origin)
    : undefined;
}
function encode(bytes: Uint8Array) {
  return btoa(String.fromCharCode(...bytes))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/, "");
}
const random = () => encode(crypto.getRandomValues(new Uint8Array(32)));
export async function startOAuth(target: string) {
  const client_id = serviceClient();
  if (!client_id || !safeTarget(target) || target === "/auth/consent")
    throw Error();
  const verifier = random(),
    state = random();
  const code_challenge = encode(
    new Uint8Array(
      await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)),
    ),
  );
  sessionStorage.setItem(
    pending,
    JSON.stringify({
      verifier,
      state,
      client_id,
      target,
      expires: Date.now() + 600000,
    }),
  );
  location.assign(
    base +
      "/oauth/authorize?" +
      new URLSearchParams({
        client_id,
        redirect_uri: location.origin + callback,
        response_type: "code",
        state,
        scope: "email",
        code_challenge,
        code_challenge_method: "S256",
      }),
  );
}
async function request(path: string, token?: string, body?: object) {
  const response = await fetch(base + path, {
    headers: {
      apikey: key,
      "Content-Type": "application/json",
      ...(token ? { Authorization: "Bearer " + token } : {}),
    },
    method: body ? "POST" : "GET",
    body: body ? JSON.stringify(body) : undefined,
    credentials: "omit",
    redirect: "error",
    cache: "no-store",
  });
  if (!response.ok) throw Error();
  return response.json();
}
// Only inspect tokens returned directly by the configured Auth server.
// The user endpoint validates the bearer and supplies the authoritative UUID.
async function validate(
  tokens: { access_token: string; refresh_token: string },
  client: string,
  actor?: string,
) {
  if (!tokens.access_token || !tokens.refresh_token) throw Error();
  const payload = JSON.parse(
    new TextDecoder().decode(
      Uint8Array.from(
        atob(
          tokens.access_token
            .split(".")[1]
            .replaceAll("-", "+")
            .replaceAll("_", "/"),
        ),
        (c) => c.charCodeAt(0),
      ),
    ),
  );
  const user = await request("/user", tokens.access_token);
  if (
    payload.client_id !== client ||
    payload.role !== "authenticated" ||
    payload.sub !== user.id ||
    !uuid.test(user.id) ||
    user.is_anonymous ||
    (actor && user.id !== actor)
  )
    throw Error();
  return user;
}
export async function finishOAuth(actor?: string) {
  const client_id = serviceClient(),
    q = new URLSearchParams(location.search),
    hash = location.hash;
  history.replaceState(null, "", callback);
  const flow = JSON.parse(sessionStorage.getItem(pending) || "null");
  sessionStorage.removeItem(pending);
  if (
    !client_id ||
    hash ||
    q.has("error") ||
    q.getAll("code").length !== 1 ||
    !q.get("code") ||
    q.getAll("state").length !== 1 ||
    !flow ||
    flow.state !== q.get("state") ||
    flow.client_id !== client_id ||
    !Number.isFinite(flow.expires) ||
    flow.expires <= Date.now() ||
    !safeTarget(flow.target) ||
    flow.target === "/auth/consent"
  )
    throw Error();
  const tokens = await request("/oauth/token", undefined, {
    grant_type: "authorization_code",
    code: q.get("code"),
    redirect_uri: location.origin + callback,
    client_id,
    code_verifier: flow.verifier,
  });
  const user = await validate(tokens, client_id, actor);
  return { tokens, user, target: flow.target as string };
}
// GoTrue rejects OAuth grants on the ordinary SDK refresh endpoint.
export const identityFetch: typeof fetch = async (input, init) => {
  const client = serviceClient();
  if (
    client &&
    String(input) === base + "/token?grant_type=refresh_token" &&
    init?.method === "POST" &&
    typeof init.body === "string"
  ) {
    const { refresh_token } = JSON.parse(init.body);
    const storage =
      "sb-" + new URL(base).hostname.split(".")[0] + "-auth-token";
    const session = JSON.parse(localStorage.getItem(storage) || "null");
    if (
      refresh_token &&
      session?.refresh_token === refresh_token &&
      session.access_token
    ) {
      const payload = JSON.parse(
        atob(
          session.access_token
            .split(".")[1]
            .replaceAll("-", "+")
            .replaceAll("_", "/"),
        ),
      );
      if (payload.client_id === client) {
        const res = await fetch(base + "/oauth/token", {
          method: "POST",
          headers: { apikey: key, "Content-Type": "application/json" },
          body: JSON.stringify({
            client_id: client,
            grant_type: "refresh_token",
            refresh_token,
          }),
          cache: "no-store",
          credentials: "omit",
          redirect: "error",
          signal: init.signal,
        });
        if (!res.ok) return res;
        const tokens = await res.json();
        const user = await validate(tokens, client, session.user.id);
        return Response.json({ ...tokens, user });
      }
    }
  }
  return fetch(input, init);
};
const resume = "tiyin:oauth:authorization";
export function authorization() {
  if (!enabled() || location.origin !== center) throw Error();
  const id =
    new URLSearchParams(location.search).get("authorization_id") ||
    sessionStorage.getItem(resume) ||
    "";
  history.replaceState(null, "", "/auth/consent");
  if (!/^[A-Za-z0-9]{32}$/.test(id)) throw Error();
  sessionStorage.setItem(resume, id);
  return id;
}
export async function consent(
  id: string,
  token: string,
  actor: string,
  action?: "approve" | "deny",
  expected?: string,
) {
  if (
    !enabled() ||
    location.origin !== center ||
    !/^[A-Za-z0-9]{32}$/.test(id) ||
    id !== sessionStorage.getItem(resume)
  )
    throw Error();
  const result = await request(
    "/oauth/authorizations/" + id + (action ? "/consent" : ""),
    token,
    action ? { action } : undefined,
  );
  if (result.redirect_url) {
    const url = new URL(result.redirect_url);
    if (
      !clients.has(url.origin) ||
      url.username ||
      url.password ||
      url.hash ||
      url.pathname !== callback ||
      (expected && expected !== url.origin) ||
      !url.searchParams.get("state") ||
      (!url.searchParams.has("code") && !url.searchParams.has("error"))
    )
      throw Error();
    sessionStorage.removeItem(resume);
    location.replace(url.href);
    return;
  }
  const origin = [...clients.keys()].find(
    (o) => clients.get(o) === result.client?.id,
  );
  if (
    action ||
    !origin ||
    result.user?.id !== actor ||
    result.redirect_uri !== origin + callback ||
    result.scope !== "email" ||
    result.authorization_id !== id
  )
    throw Error();
  return origin;
}
