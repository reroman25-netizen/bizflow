// JSON input only. Media references are opaque IDs resolved against a server-owned
// manifest for this business/app. Never render strings as markup or URL attributes.
export type Block = {
  kind: "cover" | "text" | "product" | "section" | "image" | "slide";
  text: string;
  product?: string;
  media?: string;
};
export type AppDesign = {
  version: 1;
  theme: "ocean" | "clay" | "forest";
  menu: boolean;
  accent?: string;
  catalog?: boolean;
  pages: { title: string; hidden?: boolean; label?: string; blocks: Block[] }[];
};
export function validateDesign(
  raw: string,
  allowed: ReadonlySet<string>,
  products: ReadonlySet<string> = new Set(),
): AppDesign {
  const fail = (): never => {
    throw new Error("Invalid application design");
  };
  if (typeof raw !== "string" || Buffer.byteLength(raw) > 65536) fail();
  const root = JSON.parse(raw);
  function shape(x: unknown, keys: string[]) {
    if (
      !x ||
      typeof x !== "object" ||
      Array.isArray(x) ||
      Object.keys(x).some((k) => !keys.includes(k))
    )
      fail();
  }
  function plain(s: unknown, max: number) {
    if (
      typeof s !== "string" ||
      !s.trim() ||
      s.length > max ||
      /[<>\u0000-\u001f]|(?:javascript|data|vbscript|https?):|\/\//iu.test(
        s.normalize("NFKC"),
      )
    )
      fail();
  }
  shape(root, ["version", "theme", "menu", "pages", "accent", "catalog"]);
  if (
    root.version !== 1 ||
    (root.accent !== undefined &&
      (typeof root.accent !== "string" ||
        !/^#[0-9a-f]{6}$/i.test(root.accent))) ||
    (root.catalog !== undefined && typeof root.catalog !== "boolean") ||
    !["ocean", "clay", "forest"].includes(root.theme) ||
    typeof root.menu !== "boolean" ||
    !Array.isArray(root.pages) ||
    root.pages.length < 1 ||
    root.pages.length > 12
  )
    fail();
  for (const p of root.pages) {
    shape(p, ["title", "blocks", "hidden", "label"]);
    if (p.label !== undefined) plain(p.label, 20);
    if (p.hidden !== undefined && typeof p.hidden !== "boolean") fail();
    plain(p.title, 40);
    if (!Array.isArray(p.blocks) || p.blocks.length > 32) fail();
    for (const b of p.blocks) {
      shape(b, ["kind", "text", "media", "product"]);
      plain(b.text, 160);
      if (b.kind === "product") {
        if (
          b.media !== undefined ||
          typeof b.product !== "string" ||
          !products.has(b.product)
        )
          fail();
        continue;
      }
      if (b.product !== undefined) fail();
      if (b.kind === "text" || b.kind === "section") {
        if (b.media !== undefined) fail();
      } else if (
        !["cover", "image", "slide"].includes(b.kind) ||
        typeof b.media !== "string" ||
        !/^[-a-zA-Z0-9_]{1,64}$/.test(b.media) ||
        (b.kind === "cover" && b.media.startsWith("v_")) ||
        !allowed.has(b.media)
      )
        fail();
    }
  }
  return root;
}
