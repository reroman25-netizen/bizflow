import "server-only";
import { createBlock, entries, storeDefaults, type Block, type Catalog, type StudioPlan, type Kind } from "../model";

export function initial(catalog: Catalog): StudioPlan {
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


export function projectBuyer(plan: StudioPlan, buyer: Catalog, accent?: string) {
  const blocks = plan.blocks.filter((block) => block.visible).map((block): Block => {
    const permitted = new Set(entries(buyer, block.kind).map((item) => item.id));
    return { ...block, ids: block.ids.filter((id) => permitted.has(id)) };
  });
  const categories = new Set(blocks.filter((block) => block.kind === "category").flatMap((block) => block.ids));
  const media = new Set(blocks.filter((block) => block.kind === "media" || block.kind === "banner").flatMap((block) => block.ids));
  const storefront = {
    ...buyer,
    categories: buyer.categories.filter((item) =>
      categories.has(item.id) || [...buyer.products, ...buyer.services].some((p) => p.categoryId === item.id))
      .map((item) => categories.has(item.id) ? item : { ...item, image: "", optimized: undefined }),
    media: buyer.media.filter((item) => media.has(item.id)),
  };
  return { plan: { ...plan, settings: accent ? { ...plan.settings, accent } : plan.settings, blocks }, storefront };
}

// The runtime has already scoped products to visible Blocks Studio blocks.
// The legacy page layout must not filter that product list again.
export function blocksSnapshot<T extends {document: unknown}>(snapshot: T): T {
  const legacy = snapshot.document as import("@/lib/appDesign.server").AppDesign;
  return {
    ...snapshot,
    document: {
      ...legacy,
      catalog: true,
      pages: legacy.pages.map((page, index) => index === 0 ? { ...page, hidden: false } : page),
    },
  };
}
