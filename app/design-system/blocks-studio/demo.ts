import {
  createBlock,
  entries,
  type Catalog,
  type Product,
  type Service,
} from "./model";

const samples = {
  food: {
    name: "DONER HOUSE",
    subtitle: "Кафе",
    video: "doner",
    items: [
      ["Фирменный донер", 1590, "doner", "Курица, овощи, соус", "Донеры"],
      ["Чизбургер", 2490, "burgers", "Говядина и сыр", "Бургеры"],
      ["Лимонад", 790, "lemonades", "500 мл", "Напитки"],
      ["Комбо на двоих", 4990, "combos", "Донеры, фри, напитки", "Комбо"],
    ],
  },
  fashion: {
    name: "MONO STORE",
    subtitle: "Одежда",
    video: "hoodie",
    items: [
      ["Худи Oversize", 12900, "hoodie", "Хлопок, S–XL", "Одежда"],
      ["Кроссовки Basic", 24900, "sneakers", "Хлопковый верх", "Обувь"],
      ["Сумка Classic", 18500, "bag", "Экокожа", "Сумки"],
    ],
  },
  beauty: {
    name: "AURA BEAUTY",
    subtitle: "Студия красоты",
    video: "manicure",
    items: [
      ["Маникюр", 6000, "manicure", "Комбинированный маникюр", "Ногти"],
      ["Укладка волос", 5000, "hair", "Мягкие волны", "Волосы"],
      ["Макияж", 12000, "makeup", "Вечерний образ", "Макияж"],
    ],
  },
} as const;

export type DemoKind = keyof typeof samples;
const photo = (name: string) => "/blocks-studio/" + name + ".webp";

export function demoCatalog(kind: DemoKind): Catalog {
  const { name, subtitle, items, video } = samples[kind];
  const products: Product[] = items.map(
    ([title, price, image, description], i) => ({
      id: kind + "-p" + i,
      name: title,
      price,
      oldPrice:
        i === 0 && kind !== "beauty" ? Math.round(price * 1.2) : undefined,
      description,
      categoryId: kind + "-c" + i,
      images: [photo(image), photo(image + "-detail")],
      available: true,
      variants:
        i === 0 && kind !== "beauty"
          ? (kind === "food" ? ["Стандарт", "XL"] : ["S", "M", "L", "XL"]).map(
              (label, j) => ({
                id: kind + "-v" + j,
                label,
                price: price + (kind === "food" ? j * 400 : 0),
                oldPrice: j === 0 ? Math.round(price * 1.2) : undefined,
                available: !(kind === "fashion" && label === "XL"),
                image: j > 0 ? photo(image + "-detail") : undefined,
              }),
            )
          : undefined,
    }),
  );
  const services: Service[] =
    kind === "beauty"
      ? products.map((product, i) => ({
          ...product,
          id: kind + "-s" + i,
          duration: ["90 минут", "45 минут", "60 минут"][i],
          action: (["book", "reserve", "request"] as const)[i],
          priceMode: i === 2 ? "exact" : "from",
        }))
      : [];
  return {
    products: kind === "beauty" ? [] : products,
    services,
    categories: items.map((row, i) => ({
      id: kind + "-c" + i,
      name: row[4],
      image: photo(row[2]),
    })),
    media: items.map(([title, , image], i) => ({
      id: kind + "-m" + i,
      name: title,
      image: photo(image),
      video: i === 0 ? "/blocks-studio/" + video + ".mp4" : undefined,
      duration: i === 0 ? "0:05" : undefined,
      productIds: kind === "beauty" ? [] : [kind + "-p" + i],
      serviceIds: kind === "beauty" ? [kind + "-s" + i] : [],
    })),
    socials: [
      { id: "ig", name: "Instagram", color: "#D62976", icon: "instagram" },
      { id: "tt", name: "TikTok", color: "#202124", icon: "music" },
      { id: "tg", name: "Telegram", color: "#229ED9", icon: "send" },
      { id: "wa", name: "WhatsApp", color: "#25B965", icon: "message" },
    ],
    company: {
      name,
      logo: name[0],
      subtitle,
      image: photo(items[0][2]),
      description: "Демонстрационная витрина TIYIN.",
      address: "Демо-адрес · Талдыкорган",
      hours: "Демо · 10:00–22:00",
    },
  };
}

export function blockEntries(
  catalog: Catalog,
  kind: Parameters<typeof entries>[1],
  mode?: "photo" | "video",
) {
  return kind === "media" && mode === "video"
    ? catalog.media.filter((item) => item.video)
    : entries(catalog, kind);
}

export function demoBlocks(c: Catalog, kind: DemoKind) {
  const ordering =
    kind === "food"
      ? (["banner", "category", "product", "media", "social", "info"] as const)
      : kind === "fashion"
        ? ([
            "category",
            "banner",
            "product",
            "media",
            "info",
            "social",
          ] as const)
        : ([
            "banner",
            "service",
            "media",
            "category",
            "info",
            "social",
          ] as const);
  return ordering.map((type, index) =>
    createBlock(
      type,
      blockEntries(c, type, "video").map((item) => item.id),
      {
        id: kind + "-block-" + index,
        ...(kind === "fashion" && type === "product" ? { layout: "grid" } : {}),
      },
    ),
  );
}
