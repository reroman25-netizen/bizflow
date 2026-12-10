import { getSupabaseClient } from "@/lib/supabaseClient";

import { businessMediaLimits } from "@/lib/businessMediaLimits";
import { pwaLogoFormat } from "@/lib/pwaLogo";

import { storePublicStorefrontMedia, storefrontImageBucket } from "@/lib/storefrontMedia";
const rasterExtensions: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/jpg": "jpg",
  "image/webp": "webp",
  "image/gif": "gif",
  "image/avif": "avif",
};

export async function uploadBusinessMedia(params: {
  businessId: string;
  folder: "covers" | "products" | "logos";
  file: File;
}): Promise<{ url?: string; error?: string }> {
  const { businessId, folder, file } = params;

  if (folder !== "logos" && !Object.prototype.hasOwnProperty.call(rasterExtensions, file.type)) {
    return { error: "Выберите изображение в формате JPG, PNG, WebP, GIF или AVIF." };
  }

  const maxBytes = businessMediaLimits[folder];
  if (file.size > maxBytes) {
    return { error: `Размер фото не должен превышать ${maxBytes / (1024 * 1024)} МиБ.` };
  }

  const logoBytes = folder === "logos" ? await file.arrayBuffer() : null;
  const logo = logoBytes ? pwaLogoFormat(new Uint8Array(logoBytes)) : null;
  if (folder === "logos" && !logo) {
    return { error: "Выберите логотип в формате JPG, PNG или WebP." };
  }
  const ext = logo?.extension || rasterExtensions[file.type];
  const contentType = logo?.type || (file.type === "image/jpg" ? "image/jpeg" : file.type);
  const result = await storePublicStorefrontMedia(getSupabaseClient(), {
    businessId,
    target: { bucket: storefrontImageBucket, folder },
    body: logoBytes ?? (file.type === contentType ? file : file.slice(0, file.size, contentType)),
    extension: ext,
    contentType,
  });
  if (result.error) {
    const message = result.error.message;
    return { error: folder === "logos" ? `Ошибка загрузки логотипа в хранилище. ${message}` : message };
  }
  return { url: result.url };
}
