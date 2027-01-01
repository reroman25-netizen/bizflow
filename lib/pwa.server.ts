import type { Section } from "./catalogSections";
import { parseVariantConfig } from "./catalogVariants";
import { quote, parseLines } from "./pwaCart";
import { validateDesign } from "./appDesign.server";
import type { Asset, Profile, View } from "../components/pwa/Renderer";

// Private server adapter. Routes and the public Storage inventory come from the
// host, never from query parameters. A single statement reads the live snapshot.
export type Binding = { business: string; app: string; enabled: boolean };
export const snapshotSql = `
select a.name,a.settings->'profile' profile,a.settings->'shop' shop,d.document,
 coalesce((select jsonb_agg(jsonb_build_object('id',p.id,'name',p.name,'price',p.price,
 'description',p.description,'old_price',p.old_price,'badges',p.badges,'duration_label',p.duration_label,'gallery_urls',p.gallery_urls,'category',p.category,'item_type',p.item_type,'image_url',p.image_url) order by m.position,p.id)
 from tiyin_apps.placements m join public.products p on p.business_id=m.business_id and p.id=m.product_id
 where m.business_id=a.business_id and m.app_id=a.id and m.published and p.is_available), '[]') products
 from tiyin_apps.apps a join public.businesses b on b.id=a.business_id and b.is_active
 join tiyin_apps.designs d on d.business_id=a.business_id and d.app_id=a.id and d.state='published'
 where a.business_id=$1 and a.id=$2 and not a.legacy order by d.revision desc limit 1`;
export type Snapshot = {
  name: string;
  profile: Profile | null;
  shop: boolean;
  document: unknown;
  sections?: Section[] | null;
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
  storageOrigin?: string,
): Promise<View | null> {
  if (!binding?.enabled) return null;
  const { business, app } = binding;
  const [r] = await read(snapshotSql, [business, app]);
  if (!r || !safe(r.name)) return null;
  const assets = new Map<string, Asset>();
  for (const a of inventory) {
    if (
      a.business !== business ||
      !/^([plscv])_([a-f0-9-]{36})_(jpg|jpeg|png|webp|gif|avif|mp4|mov|webm|3gp)$/.test(
        a.id,
      )
    )
      continue;
    const video = a.id.startsWith("v_");
    if (
      video !== (a.kind === "video") ||
      video !== /_(mp4|mov|webm|3gp)$/.test(a.id) ||
      (storageOrigin
        ? a.url !==
          new URL(
            "storage/v1/object/public/" +
              (video ? "tiyin-storefront-video" : "tiyin-media") +
              "/" +
              business +
              "/" +
              (
                {
                  p: "products",
                  s: "slides",
                  v: "slides",
                  c: "covers",
                  l: "logos",
                } as Record<string, string>
              )[a.id[0]] +
              "/" +
              a.id.slice(2).replace("_", "."),
            storageOrigin.replace(/\/$/, "") + "/",
          ).href
        : a.url !== "/pwa51/files/" + business + "/" + a.id)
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
      if (b.group?.type === "categories")
        for (const item of b.group.items) if (item.icon) refs.add(item.icon);
      if (b.group && b.group.type !== "categories") {
        const target = ["products", "services"].includes(b.group.type)
          ? ids
          : refs;
        for (const item of b.group.items) target.add(item.id);
      }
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
  for (const key of ["logo", "pwaIcon"] as const) {
    const id = r.profile?.[key];
    if (id && assets.get(id)?.kind === "image") {
      profile[key] = id;
      used.add(id);
    }
  }
  const shortName = r.profile?.pwaShortName;
  if (shortName && safe(shortName) && Array.from(shortName).length <= 12)
    profile.pwaShortName = shortName;
  const color = r.profile?.brandColor;
  if (typeof color === "string" && /^#[0-9a-f]{6}$/i.test(color))
    profile.brandColor = color;
  const images = new Map(
    [...assets.values()]
      .filter((a) => a.kind === "image")
      .map((a) => [a.url, a.id]),
  );
  const visible = r.products
    .filter(
      (p) =>
        safe(p.name) &&
        Number.isSafeInteger(p.price) &&
        p.price >= 0 &&
        p.price <= Number.MAX_SAFE_INTEGER / 10000,
    )
    .map((p) => {
      const image =
        p.image_url && images.has(p.image_url) ? p.image_url : undefined;
      const config = parseVariantConfig(p.catalog_variants);
      if (config)
        for (const v of config.variants) {
          const media = v.photo && images.get(v.photo);
          if (media) used.add(media);
          else delete v.photo;
        }
      return {
        catalog_variants: config?.parameters.length ? config : undefined,
        id: p.id,
        name: p.name,
        price: p.price,
        category: safe(p.category) ? p.category : null,
        item_type: p.item_type === "service" ? "service" : "product",
        image_url: image,
        gallery_urls: Array.isArray(p.gallery_urls)
          ? p.gallery_urls.filter((url) => images.has(url)).slice(0, 20)
          : [],
        description:
          typeof p.description === "string" &&
          p.description.length <= 5000 &&
          !/[<>]|(?:javascript|data|vbscript|https?):|\/\//iu.test(
            p.description.normalize("NFKC"),
          )
            ? p.description
            : undefined,
        old_price:
          p.old_price &&
          Number.isSafeInteger(p.old_price) &&
          p.old_price > p.price
            ? p.old_price
            : undefined,
        duration_label: safe(p.duration_label) ? p.duration_label : undefined,
        badges: Array.isArray(p.badges)
          ? p.badges.filter((k) =>
              ["hit", "discount", "new", "in_stock"].includes(k),
            )
          : [],
      };
    });
  const sections = r.sections ?? [];
  const slides = new Map(
    sections.flatMap((s) =>
      s.slides.flatMap((v) => (v.key ? [[v.key, v] as const] : [])),
    ),
  );
  const icons = new Map(
    sections.flatMap((s) =>
      s.categories.map((c) => [c, s.icons?.[c]] as const),
    ),
  );
  const selected = new Set<string>();
  for (const [i, p] of d.pages.entries()) {
    if (p.hidden) {
      d.pages[i] = { title: "—", hidden: true, blocks: [] };
      continue;
    }
    p.blocks = p.blocks.filter((b) => {
      if (b.group) {
        const g = b.group;
        g.items = g.items.filter((item) => {
          if (item.librarySlide && r.sections) {
            const slide = slides.get(item.librarySlide);
            if (!slide || !assets.has(slide.id)) return false;
            item.id = slide.id;
            if (!item.caption && safe(slide.title)) item.caption = slide.title;
          }
          const { id } = item;
          if (g.type === "categories") {
            if (!visible.some((p) => p.category === id)) return false;
            if (icons.has(id)) item.icon = icons.get(id);
            if (item.icon && assets.has(item.icon)) used.add(item.icon);
            else delete item.icon;
            return true;
          }
          if (g.type === "gallery" || g.type === "slides") {
            if (!assets.has(id)) return false;
            used.add(id);
            return true;
          }
          const p = visible.find((x) => x.id === id);
          if (!p || (p.item_type === "service") !== (g.type === "services"))
            return false;
          selected.add(id);
          return true;
        });
        return !!g.items.length;
      }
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
  for (const p of products)
    for (const url of [p.image_url, ...p.gallery_urls])
      if (url) used.add(images.get(url)!);
  return {
    scope: { business, app },
    name: r.name,
    profile,
    shop,
    design: profile.brandColor ? { ...d, accent: profile.brandColor } : d,
    products,
    assets: [...assets.values()].filter((a) => used.has(a.id)),
  };
}

export function appManifest(base: string, view: View) {
  return {
    id: base,
    start_url: base,
    scope: base,
    name: view.name,
    short_name: view.profile.pwaShortName ?? view.name.slice(0, 24),
    display: "standalone",
    background_color: "#ffffff",
    theme_color: view.design.accent,
    icons: [192, 512].map((size) => ({
      src: base + "/" + size + ".png",
      type: "image/png",
      sizes: size + "x" + size,
    })),
  };
}

export function appIcon(view: View) {
  return view.assets.find((a) => a.id === (view.profile.pwaIcon ?? view.profile.logo) && a.kind === "image");
}

export async function checkCart(
  binding: Binding | undefined,
  body: unknown,
  load: (binding: Binding) => Promise<View | null>,
) {
  const lines = parseLines(body);
  if (!lines || !binding?.enabled) return null;
  const view = await load(binding);
  if (
    !view?.shop ||
    view.scope?.business !== binding.business ||
    view.scope.app !== binding.app
  )
    return null;
  return quote(lines, view.products);
}

// Internal limits are used for the cart quote. Buyers only need availability.
export function buyerProducts(products: View["products"]) {
  return products.map((p) =>
    !p.catalog_variants
      ? p
      : {
          ...p,
          catalog_variants: {
            ...p.catalog_variants,
            variants: p.catalog_variants.variants.map(({ stock, ...v }) => ({
              ...v,
              available: v.available !== false && stock !== 0,
            })),
          },
        },
  );
}
