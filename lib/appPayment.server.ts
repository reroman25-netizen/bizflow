import { createHash } from "node:crypto";
import { appsPool } from "./appsPool.server.cjs";
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
export async function verifiedPurchase(
  req: Request,
  app: unknown,
  intent: unknown,
  orderId: string,
  code: string,
  provider: string,
) {
  if (
    process.env.TIYIN_APPS_CHECKOUT !== "1" ||
    process.env.TIYIN_APPS_PAYMENTS !== "1" ||
    process.env.NEXT_PUBLIC_TIYIN_APPS !== "1" ||
    req.headers.get("origin") !== process.env.TIYIN_APPS_ORIGIN ||
    req.headers.get("x-tiyin-csrf") !== "1" ||
    req.headers.has("authorization") ||
    typeof app !== "string" ||
    !uuid.test(app) ||
    typeof intent !== "string" ||
    !uuid.test(intent)
  )
    return null;
  const cookie = (name: string) => {
    const parts = (req.headers.get("cookie") ?? "")
      .split(/;\s*/)
      .filter((x) => x.startsWith(name + "="));
    if (parts.length > 1) throw Error("Ambiguous session");
    return parts[0]?.slice(name.length + 1);
  };
  const token = cookie("__Host-basket-" + app),
    auth = cookie("__Host-t43-storefront-" + app);
  if (!token || !/^[a-f0-9]{64}$/.test(token)) return null;
  const hash = (v: string) => createHash("sha256").update(v).digest("hex");
  const pool = appsPool();
  const {
    rows: [binding],
  } = await pool.query("select * from tiyin_runtime_api.binding($1)", [app]);
  if (!binding?.auth_enabled) return null;
  const b = binding.business;
  let actor = null;
  if (auth !== undefined) {
    const {
      rows: [row],
    } = await pool.query(
      "select * from tiyin_runtime_api.check_session($1,$2,$3)",
      [b, app, hash(auth)],
    );
    if (!row?.ctx?.actor) return null;
    actor = row.ctx.actor;
  }
  const {
    rows: [result],
  } = await pool.query(
    "select tiyin_runtime_api.receipt($1,$2,$3,$4,$5) as r",
    [b, hash(JSON.stringify([app, token, intent])), intent, app, actor],
  );
  const r = result.r;
  return r &&
    r.id === orderId &&
    r.order_code === code &&
    r.payment_provider === provider &&
    ["new", "in_progress"].includes(r.status) &&
    ["unpaid", "failed"].includes(r.payment_status)
    ? b
    : null;
}
