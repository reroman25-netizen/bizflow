import { getSupabaseClient } from "@/lib/supabaseClient";
import { slideMediaLimits } from "@/lib/businessMediaLimits";

async function convertIphonePhoto(file: File) {
  if (file.size > slideMediaLimits.image) return file;
  if (!/\.(heic|heif)$/i.test(file.name) && !/^image\/(heic|heif)(-sequence)?$/i.test(file.type)) return file;

  // Use the native HEIC decoder when the WebView offers one. The server can
  // still try to decode the original if WebKit cannot decode this variant.
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const scale = Math.min(1, 4096 / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
    const context = canvas.getContext("2d");
    if (!context) return file;
    context.fillStyle = "#fff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(img, 0, 0, canvas.width, canvas.height);
    const jpeg = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, "image/jpeg", 0.9));
    return jpeg && jpeg.size <= slideMediaLimits.image ? jpeg : file;
  } catch {
    return file;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function uploadSlideMedia({ businessId, file, signal, appId }: {
  businessId: string;
  file: File;
  signal?: AbortSignal;
  appId?: string;
}): Promise<{ url?: string; mediaType?: "image" | "video"; assetId?: string; error?: string }> {
  if (!file.size) return { error: "Выбранный файл пуст." };
  if (appId && file.size > slideMediaLimits.image) return { error: "Изображение должно быть до 15 МиБ." };
  if (file.size > slideMediaLimits.video) return { error: "Видео должно быть до 50 МиБ, фото — до 15 МиБ." };

  try {
    const { data } = await getSupabaseClient().auth.getSession();
    const token = data.session?.access_token;
    if (!token) return { error: "Сессия закончилась. Войдите снова и повторите загрузку." };

    const body = await convertIphonePhoto(file);
    const response = await fetch("/api/dashboard/slide-media", {
      method: "POST",
      signal,
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/octet-stream", "X-Business-Id": businessId,
        ...(appId ? { "X-Tiyin-App": appId } : {}) },
      body,
    });

    if (response.status === 413) return { error: "Файл превышает лимит загрузки: до 15 МиБ для фото и до 50 МиБ для видео." };
    const result = await response.json();
    if (!response.ok || typeof result.url !== "string") {
      return { error: typeof result.error === "string" ? result.error : "Не удалось загрузить медиафайл." };
    }
    return { url: result.url, mediaType: result.mediaType === "video" ? "video" : "image",
      assetId: typeof result.assetId === "string" ? result.assetId : undefined };
  } catch {
    return { error: "Не удалось загрузить медиафайл. Проверьте соединение и повторите попытку." };
  }
}
