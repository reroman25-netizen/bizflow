import type { getSupabaseAdmin } from "@/lib/supabaseAdmin";
type Admin = ReturnType<typeof getSupabaseAdmin>;

export type MediaVariants = {
  small?: { url: string; width: number };
  large?: { url: string; width: number };
  video?: string;
  poster?: string;
};
type MediaAsset = { id: string; url: string; kind: "image" | "video"; folder: string; variants?: MediaVariants };

const uuid = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i;
const folders = [["s", "slides"], ["l", "logos"], ["p", "products"], ["c", "covers"], ["v", "slides"]] as const;

// Only list server-selected tenant prefixes. Documents never contain URLs.
export async function manifest(admin: Admin, business: string) {
  const variants = new Map<string, MediaVariants>();
  const lists = await Promise.all(folders.map(async ([prefix, folder]) => {
    const assets: Array<MediaAsset & { key: string }> = [];
    const bucket = admin.storage.from(prefix === "v" ? "tiyin-storefront-video" : "tiyin-media");
    const dir = business + "/" + folder;
    for (let offset = 0; ; offset += 100) {
      const { data, error } = await bucket.list(dir, { limit: 100, offset, sortBy: { column: "name", order: "asc" } });
      if (error || !data) throw Error("Storage unavailable");
      for (const f of data) {
        const [id, ...parts] = f.name.split(".");
        if (!uuid.test(id)) continue;
        const key = folder + "/" + id;
        const url = bucket.getPublicUrl(dir + "/" + f.name).data.publicUrl;
        if (parts.length === 1) {
          const ext = parts[0];
          const video = /^(mp4|mov|webm|3gp)$/i.test(ext);
          if (video !== (prefix === "v") || (!video && !/^(jpg|jpeg|png|webp|gif|avif)$/i.test(ext))) continue;
          assets.push({ key, id: prefix + "_" + id + "_" + ext, url, kind: video ? "video" : "image", folder });
          continue;
        }
        const derivative = /^v1\.(w(600|1600)-(\d{1,4})\.webp|video\.mp4|poster\.webp)$/.exec(parts.join("."));
        if (!derivative) continue;
        const group = variants.get(key) ?? {};
        if (derivative[1] === "video.mp4" && prefix === "v") group.video = url;
        if (derivative[1] === "poster.webp" && prefix === "s") group.poster = url;
        const width = Number(derivative[3]);
        if (prefix !== "v" && width > 0 && width <= Number(derivative[2])) {
          group[derivative[2] === "600" ? "small" : "large"] = { url, width };
        }
        variants.set(key, group);
      }
      if (data.length < 100) break;
    }
    return assets;
  }));
  return lists.flat().map(({ key, ...asset }): MediaAsset => {
    const set = variants.get(key);
    if (!set) return asset;
    const { small, large, video, poster } = set;
    return { ...asset, variants: asset.kind === "image" ? { small, large } : { video, poster } };
  });
}

const manifestCache = new Map<string, { expires: number; value: ReturnType<typeof manifest> }>();
export function invalidateViewManifest(business: string) {
  manifestCache.delete(business);
}

export function viewManifest(admin: Admin, business: string) {
  const now = Date.now();
  const cached = manifestCache.get(business);
  if (cached && cached.expires > now) return cached.value;
  if (manifestCache.size >= 128) manifestCache.delete(manifestCache.keys().next().value!);
  const value = manifest(admin, business).catch((error) => {
    if (manifestCache.get(business)?.value === value) invalidateViewManifest(business);
    throw error;
  });
  manifestCache.set(business, { expires: now + 18_000, value });
  return value;
}
