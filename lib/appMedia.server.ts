import type { getSupabaseAdmin } from "@/lib/supabaseAdmin";
const uuid = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i;
// Only list server-selected tenant prefixes. Documents never contain URLs.
export async function manifest(
  admin: ReturnType<typeof getSupabaseAdmin>,
  business: string,
) {
  const assets: { id: string; url: string; kind: string; folder: string }[] =
    [];
  for (const [prefix, folder] of [
    ["s", "slides"],
    ["l", "logos"],
    ["p", "products"],
    ["c", "covers"],
    ["v", "slides"],
  ]) {
    const bucket = admin.storage.from(
      prefix === "v" ? "tiyin-storefront-video" : "tiyin-media",
    );
    const dir = business + "/" + folder;
    for (let offset = 0; ; offset += 100) {
      const { data, error } = await bucket.list(dir, {
        limit: 100,
        offset,
        sortBy: { column: "name", order: "asc" },
      });
      if (error || !data) throw Error("Storage unavailable");
      for (const f of data) {
        const match =
          /^([a-f0-9-]{36})\.(jpg|jpeg|png|webp|gif|avif|mp4|mov|webm|3gp)$/i.exec(
            f.name,
          );
        if (!match || !uuid.test(match[1])) continue;
        const video = /^(mp4|mov|webm|3gp)$/i.test(match[2]);
        if (video !== (prefix === "v")) continue;
        const url = bucket.getPublicUrl(dir + "/" + f.name).data.publicUrl;
        assets.push({
          id: prefix + "_" + f.name.replace(".", "_"),
          url,
          kind: video ? "video" : "image",
          folder,
        });
      }
      if (data.length < 100) break;
    }
  }
  return assets;
}
