import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { validateDesign } from "@/lib/appDesign.server";

export const dynamic = "force-dynamic";
const uuid = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i;
const reply = (body: unknown, status = 200) =>
  Response.json(body, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
const error = (status: number) =>
  reply(
    {
      error:
        status === 409
          ? "revision_conflict"
          : status === 503
            ? "unavailable"
            : "rejected",
    },
    status,
  );
function design(input: unknown) {
  const d = validateDesign(
    JSON.stringify(input),
    new Set(["sky", "sand", "pine"]),
  );
  // No product references until the server resolves the scoped catalogue.
  if (d.pages.some((p) => p.blocks.some((b) => b.kind === "product")))
    throw new Error("Unsupported block");
  return d;
}
async function handle(req: Request) {
  try {
    const token = req.headers
      .get("authorization")
      ?.match(/^Bearer ([^\s]+)$/i)?.[1];
    if (!token) return error(401);
    const admin = getSupabaseAdmin();
    const {
      data: { user },
      error: denied,
    } = await admin.auth.getUser(token);
    if (denied || !user || user.is_anonymous) return error(401);
    const url = new URL(req.url);
    const read = req.method === "GET";
    let input;
    try {
      if (read) input = Object.fromEntries(url.searchParams);
      else {
        if (!req.headers.get("content-type")?.startsWith("application/json"))
          return error(415);
        if (Number(req.headers.get("content-length")) > 70000)
          return error(413);
        const raw = await req.text();
        if (Buffer.byteLength(raw) > 70000) return error(413);
        input = JSON.parse(raw);
      }
    } catch {
      return error(400);
    }
    if (!input || Array.isArray(input) || typeof input !== "object")
      return error(400);
    const { action, id } = input;
    if (
      typeof action !== "string" ||
      !(
        read
          ? ["catalog", "list", "get", "draft", "published"]
          : ["arrange", "create", "settings", "save", "publish"]
      ).includes(action)
    )
      return error(400);
    const single = action !== "list" && action !== "create";
    if (single && (typeof id !== "string" || !uuid.test(id))) return error(400);
    const fields = ["action", ...(single ? ["id"] : [])];
    const business = req.headers.get("x-tiyin-business");
    if (!business || !uuid.test(business)) return error(400);
    const args: Record<string, unknown> = { business };
    if (action === "arrange") {
      for (const key of ["expected", "selected"]) {
        fields.push(key);
        const ids = input[key];
        if (
          !Array.isArray(ids) ||
          !ids.every((id) => typeof id === "string" && uuid.test(id)) ||
          new Set(ids).size !== ids.length
        )
          return error(400);
        args[key] = ids;
      }
    }
    if (action === "create" || action === "settings") {
      fields.push("name", "shop");
      if (
        typeof input.name !== "string" ||
        !input.name.trim() ||
        input.name.length > 40 ||
        /[<>\u0000-\u001f]/.test(input.name) ||
        typeof input.shop !== "boolean"
      )
        return error(400);
      args.name = input.name.trim();
      args.shop = input.shop;
      if (action === "create")
        args.document = design({
          version: 1,
          theme: "ocean",
          menu: input.shop,
          pages: [{ title: "Главная", blocks: [] }],
        });
    }
    if (action === "save" || action === "publish") {
      fields.push("expected");
      if (
        !Number.isSafeInteger(input.expected) ||
        input.expected < 0 ||
        input.expected >= 2147483647
      )
        return error(400);
      args.expected = input.expected;
      if (action === "save") {
        fields.push("document");
        try {
          args.document = design(input.document);
        } catch {
          return error(422);
        }
      }
    }
    if (Object.keys(input).some((key) => !fields.includes(key)))
      return error(400);
    const call = (operation: string) =>
      admin.rpc(
        ["catalog", "arrange"].includes(operation)
          ? "tiyin_apps_catalog"
          : "tiyin_apps_workspace",
        {
          p_actor: user.id,
          p_action: operation,
          p_id: single ? id : null,
          p_args: args,
        },
      );
    function failure(code: string) {
      return error(
        code === "22023"
          ? 400
          : code === "P4090" || code === "23505" || code === "23503"
            ? 409
            : code === "42501"
              ? 403
              : code === "P0002"
                ? 404
                : 503,
      );
    }
    if (action === "publish") {
      const head = await call("draft");
      if (head.error) return failure(head.error.code);
      if (
        head.data.revision !== input.expected ||
        !head.data.draft ||
        head.data.published === input.expected
      )
        return error(409);
      try {
        design(head.data.draft);
      } catch {
        return error(422);
      }
    }
    const { data, error: dbError } = await call(action);
    if (dbError) return failure(dbError.code);
    if (data?.draft) design(data.draft);
    if (data?.live) design(data.live);
    return reply(data, action === "create" ? 201 : 200);
  } catch {
    return error(503);
  }
}
export const GET = handle;
export const POST = handle;
