import { validateDesign } from "./appDesign.server";
import type { Asset, Profile, View } from "../components/pwa/Renderer";

// Private server adapter. Routes and the public Storage inventory come from the
// host, never from query parameters. A single statement reads the live snapshot.
export type Binding = { business: string; app: string; enabled: boolean };
export const snapshotSql = `
select a.name,a.settings->'profile' profile,a.settings->'shop' shop,d.document,
 coalesce((select jsonb_agg(jsonb_build_object('id',p.id,'name',p.name,'price',p.price,
 'category',p.category,'item_type',p.item_type,'image_url',p.image_url) order by m.position,p.id)
 from tiyin_apps.placements m join public.products p on p.business_id=m.business_id and p.id=m.product_id
 where m.business_id=a.business_id and m.app_id=a.id and m.published and p.is_available), '[]') products
 from tiyin_apps.apps a join public.businesses b on b.id=a.business_id and b.is_active
 join tiyin_apps.designs d on d.business_id=a.business_id and d.app_id=a.id and d.state='published'
 where a.business_id=$1 and a.id=$2 and not a.legacy order by d.revision desc limit 1`;
type Snapshot = {
  name: string;
  profile: Profile | null;
  shop: boolean;
  document: unknown;
  products: View["products"];
};
const safe = (x: unknown): x is string =>
  typeof x === "string" &&
  x.length <= 500 &&
  !/[<>\u0000-\u001f]|(?:javascript|data|vbscript|https?):|\/\//iu.test(
    x.normalize("NFKC"),
  );
export async function published(
  binding: Binding | undefined,
  read: (query: string, args: string[]) => Promise<Snapshot[]>,
  inventory: readonly (Asset & { business: string })[],
): Promise<View | null> {
  if (!binding?.enabled) return null;
  const { business, app } = binding;
  const [r] = await read(snapshotSql, [business, app]);
  if (!r || !safe(r.name)) return null;
  const assets = new Map<string, Asset>();
  for (const a of inventory) {
    if (
      a.business !== business ||
      !/^([plscv])_([a-f0-9-]{36})_(webp|mp4)$/.test(a.id)
    )
      continue;
    const video = a.id.startsWith("v_");
    if (
      video !== (a.kind === "video") ||
      video !== a.id.endsWith("_mp4") ||
      a.url !== "/pwa51/files/" + business + "/" + a.id
    )
      continue;
    assets.set(a.id, { id: a.id, url: a.url, kind: a.kind });
  }
  // Unknown/deleted references are removed, never resolved outside this scope.
  const ids = new Set<string>(),
    refs = new Set<string>();
  const raw = r.document as View["design"];
  for (const p of raw?.pages ?? [])
    for (const b of p.blocks ?? []) {
      if (typeof b.media === "string") refs.add(b.media);
      if (typeof b.product === "string") ids.add(b.product);
    }
  const d = validateDesign(JSON.stringify(raw), refs, ids);
  const profile: Profile = {};
  for (const k of [
    "description",
    "address",
    "hours",
    "phone",
    "telegram",
    "instagram",
    "whatsapp",
  ] as const) {
    const v = r.profile?.[k];
    if (v && safe(v)) profile[k] = v;
  }
  const used = new Set<string>();
  const logo = r.profile?.logo;
  if (logo && assets.get(logo)?.kind === "image") {
    profile.logo = logo;
    used.add(logo);
  }
  const images = new Map(
    [...assets.values()]
      .filter((a) => a.kind === "image")
      .map((a) => [a.url, a.id]),
  );
  const visible = r.products
    .filter((p) => safe(p.name) && Number.isFinite(p.price))
    .map((p) => {
      const image =
        p.image_url && images.has(p.image_url) ? p.image_url : undefined;
      return {
        id: p.id,
        name: p.name,
        price: p.price,
        category: safe(p.category) ? p.category : null,
        item_type: p.item_type === "service" ? "service" : "product",
        image_url: image,
      };
    });
  const selected = new Set<string>();
  for (const [i, p] of d.pages.entries()) {
    if (p.hidden) {
      d.pages[i] = { title: "—", hidden: true, blocks: [] };
      continue;
    }
    p.blocks = p.blocks.filter((b) => {
      if (b.kind === "product") {
        if (!visible.some((x) => x.id === b.product)) return false;
        selected.add(b.product!);
      }
      if (b.media) {
        if (assets.has(b.media)) used.add(b.media);
        else if (!["sky", "pine", "sand"].includes(b.media)) delete b.media;
      }
      return true;
    });
  }
  const shop = r.shop === true;
  const products = visible.filter(
    (p) => ((d.catalog ?? shop) && !d.pages[0].hidden) || selected.has(p.id),
  );
  for (const p of products) if (p.image_url) used.add(images.get(p.image_url)!);
  return {
    name: r.name,
    profile,
    shop,
    design: d,
    products,
    assets: [...assets.values()].filter((a) => used.has(a.id)),
  };
}
