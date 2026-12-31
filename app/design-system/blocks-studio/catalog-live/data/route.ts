import { getSupabaseAdmin, verifyBusinessOwnerRequest } from "@/lib/supabaseAdmin";
import { manifest } from "@/lib/appMedia.server";
import { published, buyerProducts, type Snapshot } from "@/lib/pwa.server";
import { parseLines, quote } from "@/lib/pwaCart";
import { createBlock, entries, labels, storeDefaults, type Block, type Kind, type StudioPlan } from "../../model";
import { makeCatalog } from "../catalog.server";
import { appsPool } from "@/lib/appsPool.server.cjs";
import { createHash } from "node:crypto";
import { blocksSnapshot, initial, projectBuyer } from "../projection.server";
import { blocksReleaseEnabled, blocksStudioStage, blocksWorkspaceStage, usesBlocksCommerce, usesBlocksWorkspace } from "@/lib/blocksStudioStage";
import type { StudioData } from "../model";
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
export type StorefrontSnapshot = { business: string; snapshot: Snapshot | null; document: StoredPlan | null; released?: boolean; authEnabled?: boolean; published?: boolean };
function rpcFailure(code?: string) {
  const statuses: Record<string, number> = {
    "42501": 403, "P0002": 404, "P4090": 409, "P4220": 422, "22023": 400,
  };
  return fail(statuses[code ?? ""] ?? 503);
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
  // Older storefront documents still store their card background separately.
  { mode: "", labels: false, cardSurface: "white", page: "overview" },
  ...kinds.map((kind) => createBlock(kind, [], { id: "" })),
)));
function validValue(key: string, value: unknown, example: unknown) {
  if (typeof value !== typeof example) return false;
  if (key === "id") return typeof value === "string" && uuid.test(value);
  if (key === "page") return value === "overview";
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

async function handle(req: Request) {
  const release = blocksReleaseEnabled();
  if (!release && !blocksStudioStage()) return fail(404);
  const url = new URL(req.url);
  const mutation = req.method === "PUT";
  const workspace = url.searchParams.get("surface") === "workspace";
  const authorization = req.headers.get("authorization");
  const listing = req.method === "GET" && url.searchParams.has("scopes");
  if (release && (!workspace || !authorization || listing || req.method === "POST"))
    return fail(404);
  const owner = authorization || mutation || listing
    ? await verifyBusinessOwnerRequest(authorization) : null;
  if (owner && !owner.ok) return fail(401);
  if (owner && owner.business.is_active !== true) return fail(403);
  const admin = getSupabaseAdmin();
  if (listing && owner) {
    const result = await admin.rpc("tiyin_blocks_storefronts", {
      p_actor: owner.user.id, p_business: owner.business.id,
    });
    return result.error ? rpcFailure(result.error.code) : reply(result.data);
  }

  const app = url.searchParams.get("app");
  if (!app || !uuid.test(app)) return fail(404);
  if (blocksWorkspaceStage() && (mutation || owner || workspace) &&
      (!workspace || !usesBlocksWorkspace(app))) return fail(404);
  const result = await admin.rpc("tiyin_blocks_snapshot", {
    p_app: app, p_business: owner?.business.id ?? null,
  });
  if (result.error) return rpcFailure(result.error.code);
  const row = result.data as StorefrontSnapshot | null;
  if (!row?.snapshot || (release && (!row.released || !row.document))) return fail(404);
  const { business, snapshot } = row;
  const publishedBinding = !release || (await appsPool().query(
    "select 1 from tiyin_runtime_api.binding($1) where business=$2", [app, business],
  )).rows.length > 0;
  if (owner && owner.business.id !== business) return fail(403);
  const binding = { business, app, enabled: true };
  const inventory = (await manifest(admin, business)).flatMap((asset) =>
    asset.kind === "image" || asset.kind === "video" ? [{ ...asset, kind: asset.kind, business } as const] : []);
  const loadView = (current: Snapshot) => published(binding,
    async () => [release || usesBlocksWorkspace(app) ? blocksSnapshot(current) : current],
    inventory, process.env.NEXT_PUBLIC_SUPABASE_URL);
  let view = await loadView(snapshot);
  if (!view) return fail(404);
  const purchasableServices = view.shop && (usesBlocksCommerce(app) || (
    release && row.authEnabled && process.env.TIYIN_APPS_AUTH === "1" &&
    process.env.TIYIN_APPS_CHECKOUT === "1"
  ));

  if (req.method === "POST") {
    const raw = await req.text();
    if (Buffer.byteLength(raw) > 12000) return fail(413);
    const lines = parseLines(JSON.parse(raw));
    if (!lines) return fail(400);
    const result = quote(lines, view.products.filter((item) => purchasableServices || item.item_type !== "service"));
    return result.items.every((item) => item.price !== undefined)
      ? reply({ total: result.total }) : fail(409);
  }

  const { data: brand } = await admin.from("businesses").select("cover_url,tagline")
    .eq("id", business).eq("is_active", true).maybeSingle();
  let sections = snapshot.sections ?? [];
  const buyerCatalog = (current: NonNullable<typeof view>) => makeCatalog(current.name,
    current.profile, buyerProducts(current.products), sections, inventory, purchasableServices, release, brand ?? undefined);
  let document: StoredPlan = row.document ?? { revision: 0, plan: initial(buyerCatalog(view)) };
  let ownerCatalog: StudioData["owner"];
  if (owner) {
    const { data, error } = await admin.rpc("tiyin_apps_catalog", {
      p_actor: owner.user.id, p_action: "catalog", p_id: app,
      p_args: { business },
    });
    if (error || !data) return rpcFailure(error?.code);
    const products: Product[] = data.products;
    const catalog = makeCatalog(view.name, view.profile, products, snapshot.sections ?? [], inventory, purchasableServices, release, brand ?? undefined);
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
      const saved = await admin.rpc(release ? "tiyin_blocks_live_document" : "tiyin_blocks_document", {
        p_business: business, p_app: app, p_actor: owner.user.id,
        p_expected: change.revision, p_plan: plan,
      });
      if (saved.error || !saved.data) return rpcFailure(saved.error?.code);
      document = saved.data;
      if (release) {
        // The prior snapshot predates the save (or the first public revision).
        const refreshed = await admin.rpc("tiyin_blocks_snapshot", { p_app: app, p_business: business });
        if (refreshed.error) return rpcFailure(refreshed.error.code);
        const current = refreshed.data as StorefrontSnapshot | null;
        if (!current?.snapshot || !current.document) return fail(404);
        view = await loadView(current.snapshot);
        if (!view) return fail(404);
        sections = current.snapshot.sections ?? [];
        document = current.document;
      }
    }
  }
  const {plan: publicPlan, storefront} = projectBuyer(document.plan, buyerCatalog(view), view.profile.brandColor);
  const payload = {
    plan: owner ? document.plan : publicPlan,
    ...(owner && view.profile.brandColor ? { brandColor: view.profile.brandColor } : {}),
    revision: document.revision,
    published: mutation || publishedBinding,
    storefront,
    ...(ownerCatalog ? { owner: ownerCatalog } : {}),
  } satisfies StudioData;
  if (owner) return reply(payload);
  const body = JSON.stringify(payload);
  const etag = '"' + createHash("sha256").update(body).digest("base64url") + '"';
  const headers = { "Cache-Control": "private, no-cache", ETag: etag, Vary: "Authorization" };
  return req.headers.get("if-none-match") === etag
    ? new Response(null, { status: 304, headers })
    : new Response(body, { headers: { ...headers, "Content-Type": "application/json" } });
}

async function route(req: Request) {
  try {
    return await handle(req);
  } catch (error) {
    if (error instanceof SyntaxError) return fail(400);
    console.error("Blocks Studio:", error instanceof Error ? error.message : "request failed");
    return fail(503);
  }
}
export { route as GET, route as POST, route as PUT };
