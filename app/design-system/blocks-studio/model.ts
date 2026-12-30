import type { MediaVariants } from "@/lib/appMedia.server";

export type Size = "S" | "M" | "L";
export type Layout = "rail" | "grid" | "list";
export type Kind =
  | "banner"
  | "product"
  | "category"
  | "service"
  | "media"
  | "social"
  | "info";
export type Variant = {
  id: string;
  label: string;
  price: number;
  oldPrice?: number;
  available?: boolean;
  image?: string;
};
export type Product = {
  id: string;
  name: string;
  price: number;
  oldPrice?: number;
  description: string;
  categoryId: string;
  images: string[];
  optimized?: Record<string, MediaVariants>;
  variants?: Variant[];
  available?: boolean;
};
export type Service = Product & {
  duration: string;
  action: "book" | "reserve" | "request" | "buy" | "details";
  priceMode: "from" | "exact";
};
export type Category = { id: string; name: string; image: string; optimized?: MediaVariants };
export type Media = {
  optimized?: MediaVariants;
  id: string;
  name: string;
  image: string;
  video?: string;
  duration?: string;
  productIds?: string[];
  serviceIds?: string[];
};
export type Social = {
  id: string;
  name: string;
  url?: string;
  color: string;
  icon: string;
};
export type Company = {
  name: string;
  logo: string;
  logoImage?: string;
  subtitle: string;
  description: string;
  image: string;
  address: string;
  hours: string;
  phone?: string;
  messageUrl?: string;
};
export type Catalog = {
  products: Product[];
  services: Service[];
  categories: Category[];
  media: Media[];
  socials: Social[];
  company: Company;
};
export type Block = {
  id: string;
  kind: Kind;
  // Stored alongside the original placements so the shared catalog still sees both pages.
  page?: "overview";
  title: string;
  visible: boolean;
  ids: string[];
  layout: Layout;
  size: Size;
  ratio: string;
  radius: number;
  gap: number;
  showAll: boolean;
  mode?: "video" | "photo";
  autoplay?: boolean;
  interval?: number;
  labels?: boolean;
  accent?: string;
  surface?: "white" | "none" | "soft";
  description?: boolean;
  discount?: boolean;
  actionStyle?: "plus" | "text";
  cardSurface?: "white" | "soft" | "none";
  detailsStore?: boolean;
  detailsDiscount?: boolean;
  detailsDescription?: boolean;
  favorite?: boolean;
  duration?: boolean;
  headingSize?: number;
  indicator?: boolean;
  logo?: boolean;
  cover?: boolean;
  address?: boolean;
  hours?: boolean;
  contacts?: boolean;
  rating?: boolean;
  play?: boolean;
  linked?: boolean;
  socialSize?: number;
  socialStyle?: "soft" | "brand" | "outline";
  brandColors?: boolean;
  align?: "start" | "center";
  categorySize?: number;
  categoryStyle?: "icons" | "cards" | "text";
  bannerMode?: "full" | "peek" | "single";
};
export type StoreSettings = {
  background: string;
  accent: string;
  padding: number;
  gap: number;
  nav: "floating" | "fixed" | "none";
  navLabels: boolean;
  header: "compact" | "center";
  search: boolean;
};
export const storeDefaults: StoreSettings = {
  background: "#FFFFFF",
  accent: "#DB4545",
  padding: 8,
  gap: 12,
  nav: "floating",
  navLabels: true,
  header: "compact",
  search: true,
};
export const labels: Record<Kind, string> = {
  banner: "Баннеры",
  product: "Товары",
  category: "Категории",
  service: "Услуги",
  media: "Медиа",
  social: "Социальные сети",
  info: "Информация",
};
export const money = (n: number) =>
  new Intl.NumberFormat("ru-KZ").format(n) + " ₸";
export function createBlock(
  kind: Kind,
  ids: string[] = [],
  override: Partial<Block> = {},
): Block {
  const base: Block = {
    id: override.id ?? crypto.randomUUID(),
    kind,
    title: "",
    visible: true,
    ids: [...ids],
    layout: "rail",
    size: "M",
    ratio: "1:1",
    radius: 12,
    gap: 8,
    showAll: false,
  };
  const defaults: Record<Kind, Partial<Block>> = {
    banner: {
      ratio: "21:9",
      bannerMode: "full",
      autoplay: true,
      interval: 5,
      indicator: true,
    },
    product: {
      title: "Популярное",
      showAll: true,
      headingSize: 16,
      surface: "white",
      description: true,
      favorite: true,
      discount: true,
      actionStyle: "plus",
      detailsStore: true,
      detailsDiscount: true,
      detailsDescription: true,
    },
    category: {
      showAll: true,
      categorySize: 64,
      categoryStyle: "icons",
      surface: "soft",
    },
    service: {
      title: "Наши услуги",
      ratio: "4:3",
      accent: "#202124",
      surface: "white",
      description: true,
      favorite: true,
      duration: true,
    },
    media: {
      title: "Видео",
      ratio: "9:16",
      mode: "video",
      showAll: true,
      labels: false,
      play: true,
      linked: true,
    },
    social: {
      socialSize: 48,
      socialStyle: "soft",
      labels: true,
      brandColors: true,
      align: "center",
    },
    info: {
      surface: "white",
      logo: true,
      cover: true,
      description: true,
      address: true,
      hours: true,
      contacts: true,
      rating: false,
    },
  };
  return { ...base, ...defaults[kind], ...override };
}
export const entries = (c: Catalog, k: Kind): { id: string; name: string }[] =>
  k === "product"
    ? c.products
    : k === "service"
      ? c.services
      : k === "category"
        ? c.categories
        : k === "banner" || k === "media"
          ? c.media
          : k === "social"
            ? c.socials
            : [];
export type CartLine = {
  productId: string;
  variantId?: string;
  quantity: number;
};
export const lineKey = (p: string, v?: string) =>
  JSON.stringify([p, v ?? null]);
export function changeCart(
  lines: CartLine[],
  productId: string,
  variantId: string | undefined,
  delta: number,
): CartLine[] {
  const key = lineKey(productId, variantId);
  const existing = lines.find((l) => lineKey(l.productId, l.variantId) === key);
  const quantity = Math.max(0, (existing?.quantity ?? 0) + delta);
  return [
    ...lines.filter((l) => lineKey(l.productId, l.variantId) !== key),
    ...(quantity ? [{ productId, variantId, quantity }] : []),
  ];
}

export function canBuy(product: Product, variantId?: string) {
  if (product.available === false) return false;
  if (!product.variants?.length) return variantId === undefined;
  return product.variants.some(
    (variant) => variant.id === variantId && variant.available !== false,
  );
}

export function serviceAction(service: Service) {
  if (service.action === "details") return "Подробнее";
  return {
    book: "Записаться",
    reserve: "Забронировать",
    request: "Оставить заявку",
    buy: "Купить",
  }[service.action];
}

export type StudioPlan = { blocks: Block[]; settings: StoreSettings };

export function blockEntries(
  catalog: Catalog,
  kind: Parameters<typeof entries>[1],
  mode?: "photo" | "video",
) {
  return kind === "media" && mode === "video"
    ? catalog.media.filter((item) => item.video)
    : entries(catalog, kind);
}
