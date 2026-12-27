import { getSupabaseAdmin, verifyBusinessOwnerRequest } from "@/lib/supabaseAdmin";
import { manifest } from "@/lib/appMedia.server";
import { published, buyerProducts, type Snapshot } from "@/lib/pwa.server";
import { parseLines, quote } from "@/lib/pwaCart";
import { createBlock, entries, labels, storeDefaults, type Block, type Kind, type StudioPlan } from "../../model";
import { makeCatalog } from "../catalog.server";
import { enabled, fixture } from "../config";
import type { StudioData, StudioScope } from "../model";
import type { Product } from "@/lib/types";

export const dynamic = "force-dynamic";
const reply = (body: unknown, status = 200) => Response.json(body, {
  status, headers: { "Cache-Control": "private, no-store" },
});
const fail = (status: number) => reply({ error: "Операция с витриной недоступна" }, status);
const uuid = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/;
const maxBlocks = 80;
const kinds = Object.keys(labels) as Kind[];
type StoredPlan = { plan: StudioPlan; revision: number };
type Scope = StudioScope & { name: string; kind: string };

async function local(path: string, data?: unknown) {
  return fetch(fixture + path, {
    cache: "no-store",
    headers: { apikey: "blocks-fixture-service", "content-type": "application/json" },
    method: data ? "POST" : "GET",
    body: data ? JSON.stringify(data) : undefined,
  });
}

const dimensions: Readonly<Record<string, readonly [number, number]>> = {
  radius: [0, 60], gap: [0, 40], padding: [0, 40], interval: [1, 30],
  headingSize: [8, 48], socialSize: [20, 100], categorySize: [20, 140],
};
const choices: Record<string, string[]> = {
  layout: ["rail", "grid", "list"], size: ["S", "M", "L"],
  mode: ["photo", "video"], ratio: ["21:9", "16:9", "4:3", "1:1", "4:5", "9:16"],
  surface: ["white", "none", "soft"], cardSurface: ["white", "none", "soft"],
  actionStyle: ["plus", "text"], socialStyle: ["soft", "brand", "outline"],
  align: ["start", "center"], categoryStyle: ["icons", "cards", "text"],
  bannerMode: ["full", "peek", "single"], nav: ["floating", "fixed", "none"],
  header: ["compact", "center"],
};
const editable = new Map(Object.entries(Object.assign(
  { mode: "", labels: false },
  ...kinds.map((kind) => createBlock(kind, [], { id: "" })),
)));
function validValue(key: string, value: unknown, example: unknown) {
  if (typeof value !== typeof example) return false;
  if (key === "id") return typeof value === "string" && uuid.test(value);
  if (key === "kind") return kinds.includes(value as Kind);
  if (key === "title") return typeof value === "string" && value.length <= 120 && !/[<>\u0000-\u001f]/.test(value);
  if (key === "accent" || key === "background") return typeof value === "string" && /^#[\da-f]{6}$/i.test(value);
  if (key in choices) return choices[key].includes(String(value));
  if (key in dimensions) return typeof value === "number" && Number.isInteger(value) &&
    value >= dimensions[key][0] && value <= dimensions[key][1];
  return typeof value === "boolean";
}
function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}
function validPlan(value: unknown): value is StudioPlan {
  if (!record(value) || Object.keys(value).length !== 2 ||
    !record(value.settings) || !Array.isArray(value.blocks) ||
    value.blocks.length > maxBlocks) return false;
  const settings = value.settings;
  const ids = new Set<string>();
  return Object.keys(settings).length === Object.keys(storeDefaults).length &&
    Object.entries(storeDefaults).every(([key, example]) => validValue(key, settings[key], example)) &&
    value.blocks.every((block) => {
      if (!record(block) || !uuid.test(String(block.id)) || ids.has(String(block.id)) ||
        !kinds.includes(block.kind as Kind) || !Array.isArray(block.ids) ||
        block.ids.length > 200 || new Set(block.ids).size !== block.ids.length ||
        !block.ids.every((id: unknown) => typeof id === "string" && id.length <= 128)) return false;
      ids.add(String(block.id));
      return ["title", "visible", "layout", "size", "ratio", "radius", "gap", "showAll"].every((key) => key in block) &&
        Object.entries(block).every(([key, field]) =>
          key === "ids" || (editable.has(key) && validValue(key, field, editable.get(key))));
    });
}
function initial(catalog: StudioData["storefront"]): StudioPlan {
  const blockKinds: Kind[] = ["banner", "category", "product", "service", "media", "social", "info"];
  return {
    settings: storeDefaults,
    blocks: blockKinds.map((kind, i) => createBlock(kind,
      entries(catalog, kind).filter((entry) => kind !== "media" || ("video" in entry && entry.video))
        .slice(0, 12).map((entry) => entry.id),
      { id: "00000000-0000-4000-8000-00000000000" + (i + 1) },
    )),
  };
}

async function handle(req: Request) {
  if (!enabled(req.headers.get("host"))) return fail(404);
  const url = new URL(req.url);
  const scopes: Scope[] = await (await local("/scopes")).json();
  if (req.method === "GET" && url.searchParams.has("scopes")) return reply(scopes);
  const scope = scopes.find((item) => item.app === url.searchParams.get("app"));
  if (!scope) return fail(404);
  const binding = { business: scope.business, app: scope.app, enabled: true };
  const admin = getSupabaseAdmin();
  const inventory = (await manifest(admin, scope.business)).flatMap((asset) =>
    asset.kind === "image" || asset.kind === "video" ? [{ ...asset, kind: asset.kind, business: scope.business } as const] : []);
  const snapshot: Snapshot | null = await (await local("/snapshot", scope)).json();
  const view = await published(binding, async () => snapshot ? [snapshot] : [], inventory, fixture);
  if (!snapshot || !view) return fail(404);
  const mutation = req.method === "PUT";
  if (req.method === "POST") {
    const lines = parseLines(await req.json());
    if (!lines) return fail(400);
    const result = quote(lines, view.products.filter((item) => item.item_type !== "service"));
    return result.items.every((item) => item.price !== undefined)
      ? reply({ total: result.total }) : fail(409);
  }
  const authorization = req.headers.get("authorization");
  const owner = authorization || mutation ? await verifyBusinessOwnerRequest(authorization) : null;
  if (owner && !owner.ok) return fail(401);
  if (owner && (owner.business.id !== scope.business || owner.business.is_active !== true)) return fail(403);
  const buyer = makeCatalog(view.name, view.profile, buyerProducts(view.products), snapshot.sections ?? [], inventory);
  let document: StoredPlan = await (await local("/document", scope)).json() ??
    { revision: 0, plan: initial(buyer) };
  let ownerCatalog: StudioData["owner"];
  if (owner) {
    const { data, error } = await owner.admin.rpc("tiyin_apps_catalog", {
      p_actor: owner.user.id, p_action: "catalog", p_id: scope.app,
      p_args: { business: scope.business },
    });
    if (error || !data) return fail(error?.code === "42501" ? 403 : 503);
    const products: Product[] = data.products;
    const catalog = makeCatalog(view.name, view.profile, products, snapshot.sections ?? [], inventory);
    ownerCatalog = { business: owner.business, products, catalog };
    if (mutation) {
      const raw = await req.text();
      if (Buffer.byteLength(raw) > 64000) return fail(413);
      const change = JSON.parse(raw);
      if (!Number.isSafeInteger(change?.revision) || !validPlan(change?.plan)) return fail(400);
      if (change.revision !== document.revision) return fail(409);
      const plan: StudioPlan = change.plan;
      for (const block of plan.blocks) {
        const allowed = new Set(entries(catalog, block.kind).map((entry) => entry.id));
        const previous = document.plan.blocks.find((item) => item.id === block.id && item.kind === block.kind);
        if (block.ids.some((id) => !allowed.has(id) && !previous?.ids.includes(id))) return fail(422);
      }
      const result = await local("/document", { ...scope, actor: owner.user.id, plan, expected: change.revision });
      if (!result.ok) return fail(result.status);
      document = await result.json();
    }
  }
  const blocks = document.plan.blocks.filter((block) => block.visible).map((block): Block => {
    const permitted = new Set(entries(buyer, block.kind).map((item) => item.id));
    return { ...block, ids: block.ids.filter((id) => permitted.has(id)) };
  });
  const categories = new Set(blocks.filter((block) => block.kind === "category").flatMap((block) => block.ids));
  const media = new Set(blocks.filter((block) => block.kind === "media" || block.kind === "banner").flatMap((block) => block.ids));
  const storefront = {
    ...buyer,
    categories: buyer.categories.filter((item) =>
      categories.has(item.id) || [...buyer.products, ...buyer.services].some((p) => p.categoryId === item.id))
      .map((item) => categories.has(item.id) ? item : { ...item, image: "" }),
    media: buyer.media.filter((item) => media.has(item.id)),
  };
  return reply({
    plan: { ...document.plan, blocks: owner ? document.plan.blocks : blocks },
    revision: document.revision,
    storefront,
    ...(ownerCatalog ? { owner: ownerCatalog } : {}),
  } satisfies StudioData);
}

async function route(req: Request) {
  try {
    return await handle(req);
  } catch (error) {
    if (error instanceof SyntaxError) return fail(400);
    console.error("Blocks Studio fixture:", error instanceof Error ? error.message : "request failed");
    return fail(503);
  }
}
export { route as GET, route as POST, route as PUT };
