import { getSupabaseClient } from "@/lib/supabaseClient";

export interface UploadBusinessMediaParams {
  businessId: string;
  folder: string;
  file: File;
}

export interface UploadBusinessMediaResult {
  url?: string;
  error?: string;
}

const MAX_IMAGE_INPUT_MB = 35;
const MAX_VIDEO_INPUT_MB = 85;
const MAX_IMAGE_DIMENSION = 1600;
const JPEG_QUALITY = 0.86;

function isVideoFile(file: File): boolean {
  const t = (file.type || "").toLowerCase();
  if (t.startsWith("video/")) return true;
  return /\.(mp4|mov|m4v|webm|avi|mkv)$/i.test(file.name || "");
}

function isImageFile(file: File): boolean {
  const t = (file.type || "").toLowerCase();
  if (t.startsWith("image/")) return true;
  return /\.(jpg|jpeg|png|webp|heic|heif|gif|bmp)$/i.test(file.name || "");
}

function humanizeUploadError(rawMessage: string): string {
  const msg = (rawMessage || "").trim();
  const low = msg.toLowerCase();
  if (!msg) return "Не удалось загрузить файл. Попробуйте ещё раз.";
  if (low.includes("exceeded the maximum allowed size") || low.includes("payload too large") || low.includes("413")) {
    return "Файл слишком тяжёлый для сервера. Попробуйте фото или ролик меньшего размера.";
  }
  if (low.includes("mime type") || low.includes("not supported")) {
    return "Этот формат файла не поддерживается. Используйте JPG, PNG, WebP или MP4/MOV.";
  }
  if (low.includes("row-level security") || low.includes("403") || low.includes("unauthorized")) {
    return "Нет прав на загрузку файла. Обновите страницу и войдите в кабинет заново.";
  }
  if (low === "http 400 error" || low.includes("status code 400")) {
    return "Сервер отклонил файл (ошибка 400). Попробуйте повторить загрузку или выбрать другой файл.";
  }
  return msg;
}

/**
 * Сжимает тяжёлые фото с телефона (до 1600px по длинной стороне, JPEG 86%),
 * сохраняя высокую чёткость для Retina-экранов и уменьшая вес с 8-15 МБ до ~300-450 КБ.
 */
async function compressImageIfNeeded(file: File): Promise<File> {
  if (typeof window === "undefined") return file;
  if (!isImageFile(file)) return file;
  // GIF не пережимаем, чтобы не потерять анимацию
  if ((file.type || "").toLowerCase() === "image/gif" || /\.gif$/i.test(file.name)) {
    return file;
  }

  try {
    const objectUrl = URL.createObjectURL(file);
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error("Image decode failed"));
        el.src = objectUrl;
      });

      const origW = img.naturalWidth || img.width;
      const origH = img.naturalHeight || img.height;
      if (!origW || !origH) return file;

      // Если картинка уже компактная (< 600 КБ) и не шире 1600px — оставляем как есть
      if (
        file.size <= 600 * 1024 &&
        origW <= MAX_IMAGE_DIMENSION &&
        origH <= MAX_IMAGE_DIMENSION &&
        ["image/jpeg", "image/png", "image/webp"].includes((file.type || "").toLowerCase())
      ) {
        return file;
      }

      let targetW = origW;
      let targetH = origH;
      if (origW > MAX_IMAGE_DIMENSION || origH > MAX_IMAGE_DIMENSION) {
        if (origW >= origH) {
          targetW = MAX_IMAGE_DIMENSION;
          targetH = Math.round((origH * MAX_IMAGE_DIMENSION) / origW);
        } else {
          targetH = MAX_IMAGE_DIMENSION;
          targetW = Math.round((origW * MAX_IMAGE_DIMENSION) / origH);
        }
      }

      const canvas = document.createElement("canvas");
      canvas.width = targetW;
      canvas.height = targetH;
      const ctx = canvas.getContext("2d");
      if (!ctx) return file;

      // Белый фон на случай прозрачного PNG/HEIC при конвертации в JPEG
      ctx.fillStyle = "#FFFFFF";
      ctx.fillRect(0, 0, targetW, targetH);
      ctx.drawImage(img, 0, 0, targetW, targetH);

      const outType = (file.type || "").toLowerCase() === "image/png" && file.size < 2 * 1024 * 1024
        ? "image/png"
        : "image/jpeg";

      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob((b) => resolve(b), outType, JPEG_QUALITY)
      );

      if (!blob) return file;

      const baseName = (file.name || "photo").replace(/\.[^.]+$/, "");
      const ext = outType === "image/png" ? "png" : "jpg";
      return new File([blob], `${baseName}.${ext}`, {
        type: outType,
        lastModified: Date.now(),
      });
    } finally {
      URL.revokeObjectURL(objectUrl);
    }
  } catch {
    // Если браузер не смог декодировать экзотический формат на canvas — отдаём оригинал
    return file;
  }
}

export async function uploadBusinessMedia({
  businessId,
  folder,
  file,
}: UploadBusinessMediaParams): Promise<UploadBusinessMediaResult> {
  try {
    if (!businessId) {
      return { error: "Не определён ID магазина. Обновите страницу." };
    }
    if (!file) {
      return { error: "Файл не выбран." };
    }

    const isVideo = isVideoFile(file);
    const maxBytes = (isVideo ? MAX_VIDEO_INPUT_MB : MAX_IMAGE_INPUT_MB) * 1024 * 1024;
    if (file.size > maxBytes) {
      return {
        error: isVideo
          ? `Видео слишком большое (${Math.round(file.size / 1024 / 1024)} МБ). Загрузите ролик до ${MAX_VIDEO_INPUT_MB} МБ.`
          : `Фото слишком большое (${Math.round(file.size / 1024 / 1024)} МБ). Максимум — ${MAX_IMAGE_INPUT_MB} МБ.`,
      };
    }

    // Оптимизируем фото перед отправкой (iPhone HEIC/12МБ -> чёткий JPG ~350КБ)
    const preparedFile = isVideo ? file : await compressImageIfNeeded(file);
    const contentType =
      preparedFile.type ||
      (isVideo ? "video/mp4" : "image/jpeg");

    // 1. Получаем подписанную ссылку загрузки с сервера (авто-снятие лимита 5 МБ + обход RLS)
    const signRes = await fetch("/api/upload/signed", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        businessId,
        folder,
        fileName: preparedFile.name,
        contentType,
        fileSize: preparedFile.size,
      }),
    });

    const signJson = await signRes.json().catch(() => null);

    if (signRes.ok && signJson?.ok && signJson.bucket && signJson.path && signJson.token) {
      const supabase = getSupabaseClient();
      const { error: upErr } = await supabase.storage
        .from(String(signJson.bucket))
        .uploadToSignedUrl(String(signJson.path), String(signJson.token), preparedFile, {
          contentType,
        });

      if (!upErr && signJson.publicUrl) {
        return { url: String(signJson.publicUrl) };
      }

      // Запасной прямой PUT на signedUrl, если SDK вернул ошибку
      if (signJson.signedUrl) {
        const putRes = await fetch(String(signJson.signedUrl), {
          method: "PUT",
          headers: {
            "Content-Type": contentType,
            "x-upsert": "true",
          },
          body: preparedFile,
        });
        if (putRes.ok && signJson.publicUrl) {
          return { url: String(signJson.publicUrl) };
        }
      }

      if (upErr) {
        return { error: humanizeUploadError(upErr.message) };
      }
    }

    // 2. Резервная прямая загрузка через клиентский Supabase SDK
    const supabase = getSupabaseClient();
    const ext = (preparedFile.name.split(".").pop() || (isVideo ? "mp4" : "jpg"))
      .toLowerCase()
      .replace(/[^a-z0-9]/g, "") || "jpg";
    const fallbackPath = `${businessId}/${folder}/${Date.now()}-${Math.random()
      .toString(36)
      .slice(2, 8)}.${ext}`;

    const { error: directErr } = await supabase.storage
      .from("business-media")
      .upload(fallbackPath, preparedFile, {
        contentType,
        upsert: true,
      });

    if (directErr) {
      return {
        error: humanizeUploadError(signJson?.error || directErr.message),
      };
    }

    const { data: pub } = supabase.storage
      .from("business-media")
      .getPublicUrl(fallbackPath);

    return { url: pub.publicUrl };
  } catch (err) {
    return {
      error: humanizeUploadError(
        err instanceof Error ? err.message : "Ошибка при загрузке файла."
      ),
    };
  }
}

export const uploadMedia = uploadBusinessMedia;
