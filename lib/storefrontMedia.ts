import type { SupabaseClient } from "@supabase/supabase-js";

export const storefrontImageBucket = "tiyin-media";
export const storefrontVideoBucket = "tiyin-storefront-video";

type StorefrontMediaTarget =
  | { bucket: typeof storefrontImageBucket; folder: "covers" | "products" | "logos" | "slides" }
  | { bucket: typeof storefrontVideoBucket; folder: "slides" };

/** Storefront assets are intentionally public. Use a separate access model for private files. */
export async function storePublicStorefrontMedia(
  supabase: SupabaseClient,
  { businessId, target, body, extension, contentType }: {
    businessId: string;
    target: StorefrontMediaTarget;
    body: Blob | ArrayBuffer | ArrayBufferView;
    extension: string;
    contentType: string;
  },
) {
  const path = `${businessId}/${target.folder}/${crypto.randomUUID()}.${extension}`;
  const bucket = supabase.storage.from(target.bucket);
  const { error } = await bucket.upload(path, body, {
    cacheControl: "3600",
    upsert: false,
    contentType,
  });
  if (error) return { error };
  return { url: bucket.getPublicUrl(path).data.publicUrl };
}
