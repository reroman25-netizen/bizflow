// JSON input only. Media references are opaque IDs resolved against a server-owned
// manifest for this business/app. Never render strings as markup or URL attributes.
export type Block = {
  kind: "cover" | "text" | "product";
  text: string;
  media?: string;
};
export type AppDesign = {
  version: 1;
  theme: "ocean" | "clay" | "forest";
  menu: boolean;
  pages: { title: string; blocks: Block[] }[];
};
export function validateDesign(
  raw: string,
  allowed: ReadonlySet<string>,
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
  shape(root, ["version", "theme", "menu", "pages"]);
  if (
    root.version !== 1 ||
    !["ocean", "clay", "forest"].includes(root.theme) ||
    typeof root.menu !== "boolean" ||
    !Array.isArray(root.pages) ||
    root.pages.length < 1 ||
    root.pages.length > 12
  )
    fail();
  for (const p of root.pages) {
    shape(p, ["title", "blocks"]);
    plain(p.title, 40);
    if (!Array.isArray(p.blocks) || p.blocks.length > 32) fail();
    for (const b of p.blocks) {
      shape(b, ["kind", "text", "media"]);
      plain(b.text, 160);
      if (b.kind === "text") {
        if (b.media !== undefined) fail();
      } else if (
        !["cover", "product"].includes(b.kind) ||
        typeof b.media !== "string" ||
        !/^[-a-zA-Z0-9_]{1,64}$/.test(b.media) ||
        !allowed.has(b.media)
      )
        fail();
    }
  }
  return root;
}
