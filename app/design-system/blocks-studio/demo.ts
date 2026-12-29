import {
  type Catalog,
  type Product,
  type Service,
  createBlock,
  entries,
} from "./model";
// Local vector illustrations: no remote image dependency or real merchant information.
const art = (emoji: string, bg = "#eeeae4", wide = false) =>
  "data:image/svg+xml;charset=utf-8," +
  encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${wide ? 840 : 400} ${wide ? 360 : 400}"><rect width="100%" height="100%" fill="${bg}"/><circle cx="50%" cy="50%" r="34%" fill="#ffffff" opacity=".45"/><text x="50%" y="54%" dominant-baseline="middle" text-anchor="middle" font-size="${wide ? 160 : 145}">${emoji}</text></svg>`,
  );
const samples = {
  food: {
    name: "DONER HOUSE",
    sub: "Кафе",
    items: [
      ["Фирменный донер", 1590, "🌯", "Курица, овощи, соус", "Донеры"],
      ["Чизбургер", 2490, "🍔", "Говядина и сыр", "Бургеры"],
      ["Лимонад", 790, "🍋", "500 мл", "Напитки"],
      ["Комбо на двоих", 4990, "🍟", "Донеры, фри, напитки", "Комбо"],
    ],
  },
  fashion: {
    name: "MONO STORE",
    sub: "Одежда",
    items: [
      ["Худи Oversize", 12900, "🧥", "Хлопок, S–XL", "Одежда"],
      ["Кроссовки Basic", 24900, "👟", "Размеры 38–42", "Обувь"],
      ["Сумка Classic", 18500, "👜", "Экокожа", "Сумки"],
      ["Кепка Basic", 5900, "🧢", "Хлопок", "Аксессуары"],
    ],
  },
  beauty: {
    name: "AURA BEAUTY",
    sub: "Студия красоты",
    items: [
      ["Маникюр", 6000, "💅", "Комбинированный маникюр", "Ногти"],
      ["Укладка волос", 5000, "💇", "Укладка", "Волосы"],
      ["Макияж", 12000, "💄", "Вечерний образ", "Макияж"],
      ["Коррекция бровей", 3500, "✨", "Уход", "Брови"],
    ],
  },
};
export type DemoKind = keyof typeof samples;
export function demoCatalog(kind: DemoKind): Catalog {
  const s = samples[kind];
  const items: Product[] = s.items.map(([n, p, e, d], i) => ({
    id: "p" + i,
    name: String(n),
    price: Number(p),
    oldPrice:
      i === 0 && kind !== "beauty" ? Math.round(Number(p) * 1.2) : undefined,
    description: String(d),
    categoryId: "c" + i,
    images: [art(String(e)), art(String(e), "#dddfe4")],
    available: true,
    variants:
      i === 0 && kind !== "beauty"
        ? (kind === "food" ? ["Стандарт", "XL"] : ["S", "M", "L", "XL"]).map(
            (label, j) => ({
              id: "v" + j,
              label,
              price: Number(p) + (kind === "food" ? j * 400 : 0),
              oldPrice: j === 0 ? Math.round(Number(p) * 1.2) : undefined,
              available: true,
            }),
          )
        : undefined,
  }));
  const services: Service[] =
    kind === "beauty"
      ? items.map((p, i) => ({
          ...p,
          id: "s" + i,
          duration: ["90 минут", "45 минут", "60 минут", "30 минут"][i],
          action: "book",
          priceMode: "from",
        }))
      : [];
  return {
    products: kind === "beauty" ? [] : items,
    services,
    categories: s.items.map((r, i) => ({
      id: "c" + i,
      name: String(r[4]),
      image: art(String(r[2]), "#e9e9ed"),
    })),
    media: s.items.map((r, i) => ({
      id: "m" + i,
      name: String(r[0]),
      image: art(
        String(r[2]),
        ["#e4d8cb", "#d9dce0", "#e5e3da", "#dedad4"][i],
        true,
      ),
      duration: "0:" + String(24 + i * 4),
      productIds: kind === "beauty" ? [] : ["p" + i],
      serviceIds: kind === "beauty" ? ["s" + i] : [],
    })),
    socials: [
      { id: "ig", name: "Instagram", color: "#D62976", icon: "instagram" },
      { id: "tt", name: "TikTok", color: "#202124", icon: "music" },
      { id: "tg", name: "Telegram", color: "#229ED9", icon: "send" },
      { id: "wa", name: "WhatsApp", color: "#25B965", icon: "message" },
    ],
    company: {
      name: s.name,
      logo: s.name[0],
      subtitle: s.sub + " · Талдыкорган",
      description:
        "Демонстрационная витрина TIYIN. Данные используются только для проверки интерфейса.",
      image: art(
        kind === "beauty" ? "💅" : kind === "food" ? "🍽️" : "🛍️",
        "#dedad4",
        true,
      ),
      address: "Талдыкорган (демо)",
      hours: "Ежедневно · 10:00–22:00",
    },
  };
}
export function demoBlocks(c: Catalog) {
  return [
    createBlock(
      "banner",
      c.media.map((m) => m.id),
    ),
    createBlock(
      "category",
      c.categories.map((m) => m.id),
    ),
    createBlock(
      c.services.length ? "service" : "product",
      entries(c, c.services.length ? "service" : "product").map((m) => m.id),
    ),
    createBlock(
      "media",
      c.media.map((m) => m.id),
    ),
    createBlock(
      "social",
      c.socials.map((m) => m.id),
    ),
    createBlock("info"),
  ];
}
