export type Slide = { id: string; title: string; price: string; ratio: number };
export type Section = {
  name: string;
  products: string[];
  categories: string[];
  icons?: Record<string, string>;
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
          ["name", "products", "categories", "icons", "slides"].includes(k),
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
        Array.isArray(s.slides) &&
        s.slides.every(
          (v: Slide) =>
            v &&
            Object.keys(v).length === 4 &&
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
