export type Slide = {
  id: string;
  title: string;
  price: string;
  ratio: number;
  key?: string;
  description?: string;
};
export type Section = {
  name: string;
  products: string[];
  categories: string[];
  icons?: Record<string, string>;
  categoryIds?: Record<string, string>;
  descriptions?: Record<string, string>;
  slides: Slide[];
};
export function validSections(input: unknown, assets: Set<string>) {
  const plain = (t: unknown) =>
    typeof t === "string" &&
    t.trim() &&
    t.length <= 60 &&
    !/[<>\x00-\x1f]|javascript:|data:|\/\//i.test(t);
  const unique = (a: unknown) =>
    Array.isArray(a) && new Set(a).size === a.length;
  return (
    Array.isArray(input) &&
    input.length <= 100 &&
    input.every(
      (s: Section) =>
        s &&
        Object.keys(s).every((k) =>
          [
            "name",
            "products",
            "categories",
            "icons",
            "categoryIds",
            "slides",
            "descriptions",
          ].includes(k),
        ) &&
        plain(s.name) &&
        unique(s.products) &&
        s.products.every(
          (id) =>
            typeof id === "string" &&
            /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id),
        ) &&
        unique(s.categories) &&
        s.categories.every(plain) &&
        (s.categoryIds === undefined ||
          (!!s.categoryIds &&
            typeof s.categoryIds === "object" &&
            !Array.isArray(s.categoryIds) &&
            Object.entries(s.categoryIds).every(([name, id]) =>
              s.categories.includes(name) && typeof id === "string" &&
              /^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(id),
            ))) &&
        (s.icons === undefined ||
          (!!s.icons &&
            typeof s.icons === "object" &&
            !Array.isArray(s.icons) &&
            Object.entries(s.icons).every(
              ([k, id]) =>
                s.categories.includes(k) &&
                assets.has(id) &&
                id.startsWith("s_"),
            ))) &&
        (s.descriptions === undefined ||
          (s.descriptions &&
            typeof s.descriptions === "object" &&
            !Array.isArray(s.descriptions) &&
            Object.entries(s.descriptions).every(
              ([k, v]) =>
                s.categories.includes(k) &&
                typeof v === "string" &&
                v.length <= 500 &&
                !/[<>]/u.test(v),
            ))) &&
        Array.isArray(s.slides) &&
        s.slides.every(
          (v: Slide) =>
            v &&
            Object.keys(v).every((k) =>
              ["id", "title", "price", "ratio", "key", "description"].includes(
                k,
              ),
            ) &&
            (v.key === undefined ||
              (typeof v.key === "string" && /^[a-f0-9-]{36}$/.test(v.key))) &&
            (v.description === undefined ||
              (typeof v.description === "string" &&
                v.description.length <= 500 &&
                !/[<>]/u.test(v.description))) &&
            assets.has(v.id) &&
            (v.title === "" || plain(v.title)) &&
            typeof v.price === "string" &&
            /^\d{0,10}$/.test(v.price) &&
            [0, 1, 2, 3].includes(v.ratio),
        ),
    ) &&
    unique(input.map((x) => x.name.toLowerCase())) &&
    unique(input.flatMap((x) => x.products))
  );
}
