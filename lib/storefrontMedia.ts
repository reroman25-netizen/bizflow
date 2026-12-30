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
  const { path, bucket, error } = await storeBusinessObject(supabase, businessId, target.bucket, target.folder, body, extension, contentType, "3600");
  if (error) return { error };
  return { url: bucket.getPublicUrl(path).data.publicUrl, path };
}

export async function storePrivateConnectMedia(
  supabase: SupabaseClient,
  { businessId, threadId, body, extension, contentType }: {
    businessId: string;
    threadId: string;
    body: ArrayBufferView;
    extension: string;
    contentType: string;
  },
) {
  const {path,error}=await storeBusinessObject(supabase,businessId,"tiyin-connect-private",threadId,body,extension,contentType,"0");
  return {path,error};
}

async function storeBusinessObject(supabase:SupabaseClient,businessId:string,bucketName:string,folder:string,
  body:Blob|ArrayBuffer|ArrayBufferView,extension:string,contentType:string,cacheControl:string) {
  const path = `${businessId}/${folder}/${crypto.randomUUID()}.${extension}`;
  const bucket = supabase.storage.from(bucketName);
  const { error } = await bucket.upload(path, body, { cacheControl, upsert:false, contentType });
  return {path,bucket,error};
}
