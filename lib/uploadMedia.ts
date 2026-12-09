import { getSupabaseClient } from "@/lib/supabaseClient";

import { maxPwaLogoBytes, pwaLogoFormat } from "@/lib/pwaLogo";

const BUCKET_NAME = "tiyin-media";
const MAX_FILE_SIZE_MB = 5;

export async function uploadBusinessMedia(params: {
  businessId: string;
  folder: "covers" | "products" | "logos";
  file: File;
}): Promise<{ url?: string; error?: string }> {
  const { businessId, folder, file } = params;

  if (folder !== "logos" && !file.type.startsWith("image/")) {
    return { error: "Выберите файл изображения (JPG, PNG или WebP)." };
  }

  if (file.size > maxPwaLogoBytes) {
    return { error: `Размер фото не должен превышать ${MAX_FILE_SIZE_MB} МБ.` };
  }

  const logoBytes = folder === "logos" ? await file.arrayBuffer() : null;
  const logo = logoBytes ? pwaLogoFormat(new Uint8Array(logoBytes)) : null;
  if (folder === "logos" && !logo) {
    return { error: "Выберите логотип в формате JPG, PNG или WebP." };
  }
  const ext = logo?.extension || (file.name.split(".").pop() || "jpg").toLowerCase().replace(/[^a-z0-9]/g, "") || "jpg";
  const uniqueName = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
  const path = `${businessId}/${folder}/${uniqueName}`;

  const supabase = getSupabaseClient();
  const { error: uploadErr } = await supabase.storage
    .from(BUCKET_NAME)
    .upload(path, logoBytes ?? file, {
      cacheControl: "3600",
      upsert: false,
      contentType: logo?.type || file.type,
    });

  if (uploadErr) {
    return { error: folder === "logos" ? `Ошибка загрузки логотипа в хранилище. ${uploadErr.message}` : uploadErr.message };
  }

  const { data } = supabase.storage.from(BUCKET_NAME).getPublicUrl(path);
  return { url: data.publicUrl };
}
