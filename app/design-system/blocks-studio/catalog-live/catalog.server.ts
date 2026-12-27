import "server-only";
import { createHash } from "node:crypto";
import type { Section } from "@/lib/catalogSections";
import type { VariantConfig } from "@/lib/catalogVariants";
import { variantLabel } from "@/lib/catalogVariants";
import type { Profile, View } from "@/components/pwa/Renderer";
import type { Catalog, Media } from "../model";

type Asset = View["assets"][number];
type Offer = {
  id: string;
  name: string;
  price: number;
  category?: string | null;
  description?: string | null;
  old_price?: number | null;
  image_url?: string | null;
  gallery_urls?: string[] | null;
  item_type?: string | null;
  duration_label?: string | null;
  is_available?: boolean;
  catalog_variants?: VariantConfig | null;
};

export function makeCatalog(
  name: string,
  profile: Profile | null,
  offers: Offer[],
  sections: Section[],
  assets: Asset[],
): Catalog {
  const inventory = new Map(assets.map((asset) => [asset.id, asset]));
  const photos = new Set(assets.filter((asset) => asset.kind === "image").map((asset) => asset.url));
  const categories = new Map<string, { id: string; name: string; image: string }>();
  const media: Media[] = [];
  for (const section of sections) {
    for (const name of section.categories) {
      categories.set(name, {
        id: "category-" + createHash("sha256").update(name).digest("hex"),
        name,
        image: inventory.get(section.icons?.[name] ?? "")?.url ?? "",
      });
    }
    for (const slide of section.slides) {
      const asset = inventory.get(slide.id);
      if (!asset) continue;
      media.push({
        id: slide.key ?? slide.id,
        name: slide.title,
        image: asset.kind === "image" ? asset.url : "",
        video: asset.kind === "video" ? asset.url : undefined,
      });
    }
  }
  const result: Catalog = {
    company: {
      name, logo: name.slice(0, 1), subtitle: "", description: profile?.description ?? "",
      image: "", address: profile?.address ?? "", hours: profile?.hours ?? "",
      phone: profile?.phone,
    },
    categories: [...categories.values()], media, products: [], services: [], socials: [],
  };
  for (const offer of offers) {
    const config = offer.catalog_variants;
    const entry = {
      id: offer.id, name: offer.name, price: offer.price,
      oldPrice: offer.old_price ?? undefined, description: offer.description ?? "",
      categoryId: categories.get(offer.category ?? "")?.id ?? "",
      images: [...new Set([offer.image_url, ...(offer.gallery_urls ?? [])]
        .filter((url): url is string => !!url && photos.has(url)))],
      available: offer.is_available !== false,
      variants: config?.variants.map((variant) => ({
        id: variant.id, label: variantLabel(config, variant).join(" / "),
        image: variant.photo && photos.has(variant.photo) ? variant.photo : undefined,
        price: variant.price ?? offer.price,
        oldPrice: variant.price === undefined ? offer.old_price ?? undefined : undefined,
        available: variant.available !== false && variant.stock !== 0,
      })),
    };
    if (offer.item_type === "service") {
      result.services.push({ ...entry, action: "book", priceMode: "exact", duration: offer.duration_label ?? "" });
    } else result.products.push(entry);
  }
  return result;
}
