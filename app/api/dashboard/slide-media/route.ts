import { after, NextRequest, NextResponse } from "next/server";
import { slideMediaLimits } from "@/lib/businessMediaLimits";
import { verifyBusinessOwnerRequest } from "@/lib/supabaseAdmin";
import { enqueueMedia } from "@/lib/tiyinMediaQueue.cjs";
import { storeVariants } from "@/lib/storefrontVariants.cjs";
import { invalidateViewManifest } from "@/lib/appMedia.server";
import { validateSlideMedia } from "@/lib/slideMediaFormat";
import { storePublicStorefrontMedia, storefrontImageBucket, storefrontVideoBucket } from "@/lib/storefrontMedia";

export const runtime = "nodejs";
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
let processing = Promise.resolve();
let queued = 0;

async function readFile(request: NextRequest, limit: number) {
  const reader = request.body?.getReader();
  if (!reader) return Buffer.alloc(0);

  const chunks: Uint8Array[] = [];
  let length = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) return Buffer.concat(chunks, length);
      length += value.byteLength;
      if (length > limit) {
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

    const app = request.headers.get("x-tiyin-app");
    if (app !== null) {
      if (!uuid.test(app)) return failure("Выберите приложение.", 400);
      const scope = await owner.admin.rpc("tiyin_apps_management", {
        p_actor: owner.user.id, p_action: "management", p_id: app,
        p_args: { business: owner.business.id },
      });
      if (scope.error || scope.data?.id !== app || scope.data?.business !== owner.business.id)
        return failure("Приложение недоступно.", 403);
    }

    const limit = app ? slideMediaLimits.image : slideMediaLimits.video;
    const tooLarge = app ? "Изображение должно быть до 15 МиБ." : "Видео должно быть до 50 МиБ, фото — до 15 МиБ.";
    if (Number(request.headers.get("content-length")) > limit) return failure(tooLarge, 413);
    if (request.headers.get("content-type") !== "application/octet-stream") {
      return failure("Отправьте один медиафайл.", 415);
    }
    const data = await readFile(request, limit);
    if (!data) return failure(tooLarge, 413);
    if (data.length === 0) return failure("Выбранный файл пуст.", 400);

    const media = await validateSlideMedia(data);
    if ("error" in media) return failure(media.error, media.status);
    const isVideo = media.mediaType === "video";
    if (app && isVideo) return failure("Выберите изображение.", 415);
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
    const business = owner.business.id;
    invalidateViewManifest(business);
    if (process.env.TIYIN_MEDIA_SERVICE === "1" && upload.path) {
      try {
        await enqueueMedia(business, isVideo ? storefrontVideoBucket : storefrontImageBucket, upload.path);
      } catch {
        console.error("[tiyin-media] enqueue failed; original retained");
      }
    } else if (process.env.TIYIN_MEDIA_PROCESSING === "1" && upload.path) {
      const path = upload.path;
      after(async () => {
        if (queued >= 4) {
          console.warn("[storefront-media] worker queue full, originals retained");
          return;
        }
        queued++;
        processing = processing.then(async () => {
          try {
            await storeVariants(owner.admin, isVideo ? storefrontVideoBucket : storefrontImageBucket, path, media.bytes);
          } catch (error) {
            console.error("[storefront-media] derivative creation failed", error instanceof Error ? error.name : "processing");
          } finally {
            queued--;
            invalidateViewManifest(business);
          }
        });
        await processing;
      });
    }
    const assetId = app && upload.path ? "s_" + upload.path.split("/").at(-1)?.replace(".", "_") : undefined;
    return NextResponse.json({ url: upload.url, mediaType: media.mediaType, assetId });
  } catch {
    return failure("Не удалось загрузить медиафайл. Проверьте соединение и повторите попытку.", 500);
  }
}
