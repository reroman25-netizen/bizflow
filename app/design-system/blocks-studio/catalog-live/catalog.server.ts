import "server-only";
import type { Section } from "@/lib/catalogSections";
import type { VariantConfig } from "@/lib/catalogVariants";
import { variantLabel } from "@/lib/catalogVariants";
import type { Profile, View } from "@/components/pwa/Renderer";
import type { Catalog, Media, Social } from "../model";

type Asset = View["assets"][number] & { variants?: import("@/lib/appMedia.server").MediaVariants };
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

function profileLinks(profile: Profile | null): Social[] {
  const links: Social[] = [];
  const telegram = profile?.telegram?.replace(/^@/, "");
  if (telegram && /^[a-zA-Z0-9_]{5,32}$/.test(telegram))
    links.push({
      id: "telegram",
      name: "Telegram",
      url: "https://t.me/" + telegram,
      color: "#229ED9",
      icon: "send",
    });
  const instagram = profile?.instagram?.replace(/^@/, "");
  if (instagram && /^[a-zA-Z0-9_.]{1,30}$/.test(instagram))
    links.push({
      id: "instagram",
      name: "Instagram",
      url: "https://instagram.com/" + instagram,
      color: "#D62976",
      icon: "instagram",
    });
  const whatsapp = profile?.whatsapp?.replace(/[+ ()-]/g, "");
  if (whatsapp && /^[1-9]\d{6,14}$/.test(whatsapp))
    links.push({
      id: "whatsapp",
      name: "WhatsApp",
      url: "https://wa.me/" + whatsapp,
      color: "#25B965",
      icon: "message",
    });
  return links;
}

export function makeCatalog(
  name: string,
  profile: Profile | null,
  offers: Offer[],
  sections: Section[],
  assets: Asset[],
  purchasableServices = false,
  hideUnsupportedActions = false,
  brand?: { cover_url?: string | null; tagline?: string | null },
): Catalog {
  const inventory = new Map(assets.map((asset) => [asset.id, asset]));
  const photos = new Map(assets.filter((asset) => asset.kind === "image").map((asset) => [asset.url, asset.variants]));
  const categories = new Map<
    string,
    Catalog["categories"][number]
  >();
  const media: Media[] = [];
  for (const section of sections) {
    for (const name of section.categories) {
      const id = section.categoryIds?.[name];
      if (!id) continue;
      const icon = inventory.get(section.icons?.[name] ?? "");
      categories.set(name, {
        id,
        name,
        image: icon?.url ?? "",
        optimized: icon?.variants,
      });
    }
    for (const slide of section.slides) {
      const asset = inventory.get(slide.id);
      if (!asset || !slide.key) continue;
      media.push({
        id: slide.key,
        name: slide.title,
        optimized: asset.variants,
        image: asset.kind === "image" ? asset.url : "",
        video: asset.kind === "video" ? asset.url : undefined,
      });
    }
  }
  const logo = inventory.get(profile?.logo ?? "");
  const socials = profileLinks(profile);
  const cover = assets.find(
    (asset) =>
      asset.kind === "image" &&
      asset.id.startsWith("c_") &&
      asset.url === brand?.cover_url,
  );
  const result: Catalog = {
    company: {
      name,
      logo: name.slice(0, 1),
      logoImage: logo?.kind === "image" ? logo.url : undefined,
      subtitle: brand?.tagline ?? "",
      description: profile?.description ?? "",
      image: cover?.url ?? "",
      address: profile?.address ?? "",
      hours: profile?.hours ?? "",
      phone: profile?.phone,
      messageUrl: socials.find((link) => link.id !== "instagram")?.url,
    },
    categories: [...categories.values()],
    media,
    products: [],
    services: [],
    socials,
  };
  for (const offer of offers) {
    const config = offer.catalog_variants;
    const urls = [offer.image_url, ...(offer.gallery_urls ?? [])];
    const images = [...new Set(urls.filter((url): url is string => !!url && photos.has(url)))];
    const optimized: NonNullable<Catalog["products"][number]["optimized"]> = {};
    for (const url of [...images, ...(config?.variants.map((variant) => variant.photo) ?? [])]) {
      if (!url) continue;
      const variant = photos.get(url);
      if (variant) optimized[url] = variant;
    }
    const entry = {
      id: offer.id,
      name: offer.name,
      price: offer.price,
      oldPrice: offer.old_price ?? undefined,
      description: offer.description ?? "",
      categoryId: categories.get(offer.category ?? "")?.id ?? "",
      images,
      optimized: Object.keys(optimized).length ? optimized : undefined,
      available: offer.is_available !== false,
      variants: config?.variants.map((variant) => ({
        id: variant.id,
        label: variantLabel(config, variant).join(" / "),
        image:
          variant.photo && photos.has(variant.photo)
            ? variant.photo
            : undefined,
        price: variant.price ?? offer.price,
        oldPrice:
          variant.price === undefined
            ? (offer.old_price ?? undefined)
            : undefined,
        available: variant.available !== false && variant.stock !== 0,
      })),
    };
    if (offer.item_type === "service") {
      result.services.push({
        ...entry,
        action:
          purchasableServices && offer.price > 0
            ? "buy"
            : hideUnsupportedActions
              ? "details"
              : "book",
        priceMode: "from",
        duration: offer.duration_label ?? "",
      });
    } else result.products.push(entry);
  }
  return result;
}
