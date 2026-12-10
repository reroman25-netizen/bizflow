import { NextRequest, NextResponse } from "next/server";
import { slideMediaLimits } from "@/lib/businessMediaLimits";
import { verifyBusinessOwnerRequest } from "@/lib/supabaseAdmin";
import { validateSlideMedia } from "@/lib/slideMediaFormat";
import { storePublicStorefrontMedia, storefrontImageBucket, storefrontVideoBucket } from "@/lib/storefrontMedia";

export const runtime = "nodejs";

async function readFile(request: NextRequest) {
  const reader = request.body?.getReader();
  if (!reader) return Buffer.alloc(0);

  const chunks: Uint8Array[] = [];
  let length = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) return Buffer.concat(chunks, length);
      length += value.byteLength;
      if (length > slideMediaLimits.video) {
        await reader.cancel().catch(() => {});
        return null;
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
}

const failure = (error: string, status: number) => NextResponse.json({ error }, { status });

export async function POST(request: NextRequest) {
  const authHeader = request.headers.get("authorization");
  try {
    const owner = await verifyBusinessOwnerRequest(authHeader);
    if (!owner.ok) {
      return failure(owner.error, owner.error === "Бизнес не найден" ? 403 : 401);
    }
    if (request.headers.get("x-business-id") !== owner.business.id) {
      return failure("Загрузка доступна только для вашего бизнеса. Обновите кабинет.", 403);
    }

    const tooLarge = "Видео должно быть до 50 МиБ, фото — до 15 МиБ.";
    if (Number(request.headers.get("content-length")) > slideMediaLimits.video) return failure(tooLarge, 413);
    if (request.headers.get("content-type") !== "application/octet-stream") {
      return failure("Отправьте один медиафайл.", 415);
    }
    const data = await readFile(request);
    if (!data) return failure(tooLarge, 413);
    if (data.length === 0) return failure("Выбранный файл пуст.", 400);

    const media = await validateSlideMedia(data);
    if ("error" in media) return failure(media.error, media.status);
    const isVideo = media.mediaType === "video";
    const upload = await storePublicStorefrontMedia(owner.admin, {
      businessId: owner.business.id,
      target: { folder: "slides", bucket: isVideo ? storefrontVideoBucket : storefrontImageBucket },
      body: media.bytes,
      extension: media.extension,
      contentType: media.contentType,
    });
    if (!upload.url) {
      console.error("[slide-media] Storage rejected upload", { mediaType: media.mediaType, status: upload.error?.status, code: upload.error?.statusCode });
      return failure(isVideo
        ? "Не удалось сохранить видео. Повторите попытку. Если ошибка повторится, проверьте подключение хранилища видео."
        : "Не удалось сохранить фото в хранилище. Повторите попытку.", 502);
    }
    return NextResponse.json({ url: upload.url, mediaType: media.mediaType });
  } catch {
    return failure("Не удалось загрузить медиафайл. Проверьте соединение и повторите попытку.", 500);
  }
}
