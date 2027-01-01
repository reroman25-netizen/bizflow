import { createBlock, storeDefaults, type Kind } from "@/app/design-system/blocks-studio/model";
import { blocksFinalReleaseEnabled, blocksReleaseEnabled, blocksStudioStage, usesBlocksWorkspace } from "@/lib/blocksStudioStage";
import { validSections } from "@/lib/catalogSections";
import { manifest, viewManifest } from "@/lib/appMedia.server";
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
function design(
  input: unknown,
  assets: string[] = [],
  products: string[] = [],
) {
  return validateDesign(
    JSON.stringify(input),
    new Set(["sky", "sand", "pine", ...assets]),
    new Set(products),
  );
}
function references(doc: unknown) {
  const media: string[] = [],
    products: string[] = [];
  for (const page of (doc as import("@/lib/appDesign.server").AppDesign)
    .pages) {
    for (const block of page.blocks) {
      if (block.media) media.push(block.media);
      if (block.group?.type === "categories")
        for (const item of block.group.items)
          if (item.icon) media.push(item.icon);
      if (block.group && block.group.type !== "categories") {
        const target = ["products", "services"].includes(block.group.type)
          ? products
          : media;
        for (const item of block.group.items) target.push(item.id);
      }
      if (block.product) products.push(block.product);
    }
  }
  return { media, products };
}
// Every section is a complete replacement, with no arbitrary service metadata.
function validSettings(section: unknown, raw: unknown) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return false;
  const v = raw as Record<string, unknown>;
  const allowed = (keys: string[]) =>
    Object.keys(v).every((k) => keys.includes(k));
  const flags = (keys: string[]) =>
    keys.every((k) => typeof v[k] === "boolean");
  const plain = (value: unknown, max: number) =>
    typeof value === "string" &&
    value.trim().length > 0 &&
    value.length <= max &&
    !/[<>\u0000-\u001f]|(?:javascript|data|vbscript|https?):|\/\//iu.test(
      value.normalize("NFKC"),
    );
  if (section === "profile") {
    const limits: Record<string, number> = {
      name: 40,
      description: 500,
      address: 180,
      hours: 120,
      phone: 40,
      telegram: 64,
      instagram: 64,
      whatsapp: 40,
      logo: 64,
      pwaIcon: 64,
      pwaShortName: 12,
      brandColor: 7,
    };
    return (
      allowed(["shop", ...Object.keys(limits)]) &&
      flags(["shop"]) &&
      plain(v.name, 40) &&
      Object.entries(v).every(([k, val]) => {
        if (k === "shop") return true;
        if (!plain(val, limits[k])) return false;
        if (k === "brandColor") return /^#[0-9a-f]{6}$/i.test(String(val));
        if (k === "instagram" || k === "telegram")
          return /^@?[a-z0-9_.]+$/i.test(String(val));
        if (k === "phone" || k === "whatsapp")
          return (
            /^[+()0-9 .-]+$/.test(String(val)) &&
            String(val).replace(/\D/g, "").length >= 5
          );
        return true;
      })
    );
  }
  if (section === "delivery") {
    const modes = ["pickup", "courier", "yandex"],
      costs = ["price", "free", "minimum"],
      overrides = ["courierPrice", "courierFree", "courierMinimum"];
    return (
      allowed([...modes, ...costs, ...overrides, "mode", "address", "pickupPoint"]) &&
      flags(modes) &&
      (v.mode === undefined || v.mode === "fixed" || v.mode === "included") &&
      (v.address === undefined || plain(v.address, 180)) &&
      (v.pickupPoint === undefined || (typeof v.pickupPoint === "string" && uuid.test(v.pickupPoint))) &&
      [...costs, ...overrides].every(
        (k) =>
          v[k] === undefined || (v[k] === null && overrides.includes(k)) ||
          (Number.isSafeInteger(v[k]) && Number(v[k]) >= 0 && Number(v[k]) <= 2147483647),
      )
    );
  }
  const keys =
    section === "payments"
      ? ["kaspi", "halyk", "manual", "freedom", "cash"]
      : section === "bonuses"
        ? ["bonuses"]
        : [];
  return keys.length > 0 && allowed(keys) && flags(keys);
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
    if (action === "sections") {
      const business = req.headers.get("x-tiyin-business");
      if (!business || !uuid.test(business)) return error(400);
      const owner = await admin.rpc("tiyin_apps_workspace", {
        p_actor: user.id,
        p_action: "list",
        p_id: null,
        p_args: { business },
      });
      if (owner.error) return error(owner.error.code === "42501" ? 403 : 503);
      const assets = await manifest(admin, business);
      if (
        !read &&
        (!Number.isSafeInteger(input.expected) ||
          input.expected < 0 ||
          !validSections(input.sections, new Set(assets.map((a) => a.id))))
      )
        return error(400);
      const r = await admin.rpc((blocksReleaseEnabled() || blocksStudioStage()) ? "tiyin_catalog_sections_stable" : "tiyin_catalog_sections", {
        p_actor: user.id,
        p_business: business,
        p_expected: read ? null : input.expected,
        p_sections: read ? null : input.sections,
      });
      if (r.error)
        return error(
          r.error.code === "P4090" ? 409 : r.error.code === "42501" ? 403 : 503,
        );
      return reply({ ...r.data, assets });
    }
    if (
      typeof action !== "string" ||
      !(
        read
          ? [
              "management",
              "orders",
              "history",
              "media",
              "catalog",
              "list",
              "get",
              "draft",
              "published",
            ]
          : [
              "configure",
              "archive",
              "arrange",
              "create",
              "settings",
              "save",
              "publish",
            ]
      ).includes(action)
    )
      return error(400);
    const single = action !== "list" && action !== "create";
    if (single && (typeof id !== "string" || !uuid.test(id))) return error(400);
    const fields = ["action", ...(single ? ["id"] : [])];
    const includeLogos = action === "list" && input.logos === "1";
    if (includeLogos) fields.push("logos");
    const includeDeliveryPoint = action === "management" && input.deliveryPoint === "1";
    if (includeDeliveryPoint) fields.push("deliveryPoint");
    const business = req.headers.get("x-tiyin-business");
    if (!business || !uuid.test(business)) return error(400);
    const args: Record<string, unknown> = { business };
    if (action === "management" || action === "configure") args.identity = true;
    if (action === "configure" || action === "settings") {
      fields.push("expected");
      if (
        !Number.isSafeInteger(input.expected) ||
        input.expected < 0 ||
        input.expected >= 2147483647
      )
        return error(400);
      args.expected = input.expected;
      if (action === "configure") {
        fields.push("section", "value");
        if (!validSettings(input.section, input.value)) return error(400);
        args.section = input.section;
        args.value = input.value;
        if (input.pickupDetails !== undefined) {
          fields.push("pickupDetails");
          if (input.section !== "delivery" || process.env.TIYIN_DELIVERY_WORKSPACE !== "1") return error(400);
          const point = input.pickupDetails;
          if (!point || typeof point !== "object" || Array.isArray(point) ||
            Object.keys(point).some(k => !["city","address","lat","lng","phone","comment","entrance"].includes(k)) ||
            typeof point.city !== "string" || typeof point.address !== "string" ||
            typeof point.phone !== "string" || typeof point.comment !== "string" ||
            (point.entrance !== undefined && typeof point.entrance !== "string") ||
            (point.lat !== null && !Number.isFinite(point.lat)) ||
            (point.lng !== null && !Number.isFinite(point.lng))) return error(400);
          args.pickupDetails = point;
        }
      }
    }
    if (action === "archive") {
      fields.push("asset", "archived");
      if (
        typeof input.asset !== "string" ||
        typeof input.archived !== "boolean"
      )
        return error(400);
      args.asset = input.asset;
      args.archived = input.archived;
    }
    if (action === "history") {
      fields.push("revision");
      const revision = Number(input.revision);
      if (!Number.isInteger(revision) || revision < 1 || revision > 2147483647)
        return error(400);
      args.revision = revision;
    }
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
      if (action === "create") {
        fields.push("starter");
        const template = input.starter;
        if (
          template !== undefined &&
          (!["products", "services", "store", "company"].includes(template) ||
            input.shop !== (template !== "company"))
        )
          return error(400);
        const group = (type: string, text: string, hideTitle = false) => ({
          kind: "section",
          text,
          group: {
            type,
            hideTitle,
            layout:
              type === "categories" || type === "slides" ? "rail" : "grid",
            size: 1,
            items: [],
          },
        });
        const blocks =
          template === "store"
            ? [
                group("slides", "Слайды"),
                group("categories", "Категории"),
                group("products", "Товары"),
              ]
            : template === "products"
              ? [group("products", "Товары", true)]
              : template
                ? [
                    group("gallery", "Фото и видео", true),
                    group("services", "Услуги"),
                  ]
                : [];
        args.document = design({
          version: 1,
          theme: "ocean",
          menu: input.shop,
          pages: [{ title: "Главная", blocks }],
          ...(template ? { catalog: false } : {}),
        });
      }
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
          args.document = input.document;
        } catch {
          return error(422);
        }
      }
    }
    if (Object.keys(input).some((key) => !fields.includes(key)))
      return error(400);
    const call = (operation: string) =>
      admin.rpc(
        ["management", "configure", "settings"].includes(operation)
          ? "tiyin_apps_management"
          : operation === "orders"
            ? "tiyin_apps_orders"
            : ["archive", "media"].includes(operation)
              ? "tiyin_apps_library"
              : operation === "history"
                ? "tiyin_apps_history"
                : ["catalog", "arrange"].includes(operation)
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
      if (code === "P4220") return error(422);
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
    const release = blocksReleaseEnabled();
    const finalRelease = blocksFinalReleaseEnabled();
    const activeBlocks = async (items: string[]) => {
      if (!release || !items.length) return new Set<string>();
      const result = await admin.rpc("tiyin_blocks_modes", { p_business: business, p_apps: items });
      if (result.error || !Array.isArray(result.data)) throw Error("Blocks mode unavailable");
      return new Set<string>(result.data);
    };
    if (action === "create" && release) {
      // Retain a minimal publication for existing bindings and rollback.
      // The chosen starter belongs exclusively to the Blocks document.
      args.document = design({
        version: 1, theme: "ocean", menu: input.shop, catalog: input.shop,
        pages: [{ title: "Главная", blocks: [] }],
      });
      const starters: Record<string, Kind[]> = {
        products: ["product"], services: ["service"], store: ["banner", "category", "product"],
        company: ["banner", "info"],
      };
      const kinds = starters[String(input.starter ?? (input.shop ? "store" : "company"))];
      const plan = { settings: storeDefaults, blocks: kinds.map((kind) => createBlock(kind, [])) };
      const created = await admin.rpc("tiyin_blocks_create", { p_actor: user.id, p_args: args, p_plan: plan });
      return created.error ? failure(created.error.code) : reply(created.data, 201);
    }
    if (release && single && ["save", "publish", "draft", "history", "published"].includes(action)) {
      if (finalRelease || (await activeBlocks([id])).has(id)) {
        const own = await call("get");
        return own.error ? failure(own.error.code) : error(409);
      }
    }
    if ((action === "save" || action === "publish") && usesBlocksWorkspace(id)) {
      const own = await call("get");
      return own.error ? failure(own.error.code) : error(409);
    }
    if (
      action === "configure" &&
      input.section === "profile" &&
      (input.value.logo || input.value.pwaIcon)
    ) {
      const own = await call("management");
      if (own.error) return failure(own.error.code);
      const images = await manifest(admin, business);
      if ([input.value.logo, input.value.pwaIcon].some((id) =>
        id && !images.some((a) => a.kind === "image" && a.id === id)))
        return error(422);
    }
    if (action === "media" || action === "archive") {
      const app = await call("media");
      if (app.error) return failure(app.error.code);
      const files = await manifest(admin, business);
      if (action === "archive" && !files.some((f) => f.id === input.asset))
        return error(404);
      const result = action === "archive" ? await call("archive") : app;
      if (result.error) return failure(result.error.code);
      return reply({
        business,
        id,
        assets: files.map((f) => ({
          ...f,
          archived: result.data.includes(f.id),
        })),
      });
    }
    async function verify(doc: unknown) {
      const refs = references(doc);
      let files: string[] = [],
        products: string[] = [];
      if (
        refs.products.length ||
        refs.media.some((id) => !["sky", "sand", "pine"].includes(id))
      ) {
        const scope = await call("catalog");
        if (scope.error) throw Error();
        products = scope.data.products.map((p: { id: string }) => p.id);
        if (refs.media.length)
          files = (await manifest(admin, business!)).map((a) => a.id);
      }
      return design(doc, files, products);
    }
    if (action === "save") {
      try {
        args.document = await verify(input.document);
      } catch {
        return error(422);
      }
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
        await verify(head.data.draft);
      } catch {
        return error(422);
      }
    }
    const { data, error: dbError } = await call(action);
    if (dbError) return failure(dbError.code);
    if (includeDeliveryPoint && process.env.TIYIN_DELIVERY_WORKSPACE === "1") {
      if (data?.business !== business || data?.id !== id) return error(404);
      const point = await admin.rpc("delivery_effective_config", { p_business: business, p_app: id });
      if (point.error || !point.data) return error(503);
      return reply({ ...data, deliveryPoint: point.data });
    }
    // Historical references may have disappeared. Rendering resolves them only
    // against the current catalog and manifest, never via raw strings.
    for (const doc of [data?.draft, data?.live, data?.document]) {
      if (!doc) continue;
      const refs = references(doc);
      design(doc, refs.media, refs.products);
    }
    if (action === "list" && Array.isArray(data)) {
      const apps = finalRelease ? data.filter((row) => !row.legacy) : data;
      const active = await activeBlocks(apps.map((row) => row.id));
      if (finalRelease && apps.some((row) => !active.has(row.id))) return error(503);
      const logos = new Map<string, string>();
      if (includeLogos && apps.length) {
        const assets = new Map((await viewManifest(admin, business).catch(() => [])).map((asset) => [asset.id, asset]));
        for (let offset = 0; assets.size && offset < apps.length; offset += 8) {
          await Promise.all(apps.slice(offset, offset + 8).map(async (row) => {
            if (row.business !== business) return;
            const result = await admin.rpc("tiyin_apps_management", {
              p_actor: user.id, p_action: "management", p_id: row.id, p_args: { business },
            });
            if (result.error || result.data?.business !== business || result.data?.id !== row.id) return;
            const asset = assets.get(result.data.profile?.logo);
            if (asset?.kind === "image") logos.set(row.id, asset.variants?.small?.url ?? asset.url);
          }));
        }
      }
      return reply(apps.map((row) => ({
        ...row, blocksWorkspace: active.has(row.id) || usesBlocksWorkspace(row.id),
        ...(logos.has(row.id) ? { logoUrl: logos.get(row.id) } : {}),
      })));
    }
    if (action === "get" && data) {
      const active = (await activeBlocks([data.id])).has(data.id);
      if (finalRelease && !active) return error(data.legacy ? 404 : 503);
      if (active) {
        const { draft, live, ...row } = data;
        return reply({ ...row, blocksWorkspace: true });
      }
      return reply({ ...data, blocksWorkspace: usesBlocksWorkspace(data.id) });
    }
    return reply(data, action === "create" ? 201 : 200);
  } catch {
    return error(503);
  }
}
export const GET = handle;
export const POST = handle;
