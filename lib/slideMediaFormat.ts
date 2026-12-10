import sharp from "sharp";
import { slideMediaLimits } from "@/lib/businessMediaLimits";

const maxImagePixels = 40_000_000;
const imageFormats = {
  jpeg: ["image/jpeg", "jpg"],
  png: ["image/png", "png"],
  webp: ["image/webp", "webp"],
  gif: ["image/gif", "gif"],
} as const;

function isoVideoFormat(bytes: Buffer) {
  let format: { contentType: string; extension: string } | undefined;
  let moov = false;
  let mdat = false;
  for (let offset = 0; offset + 8 <= bytes.length;) {
    const kind = bytes.toString("ascii", offset + 4, offset + 8);
    const shortSize = bytes.readUInt32BE(offset);
    const header = shortSize === 1 ? 16 : 8;
    if (offset + header > bytes.length) return null;
    const size = shortSize === 0 ? bytes.length - offset
      : shortSize === 1 ? Number(bytes.readBigUInt64BE(offset + 8)) : shortSize;
    if (size < header || size > bytes.length - offset) return null;
    if (kind === "ftyp" && size >= header + 8) {
      const brand = bytes.toString("ascii", offset + header, offset + header + 4);
      if (brand === "qt  ") format = { contentType: "video/quicktime", extension: "mov" };
      else if (/^3g[p2]/.test(brand)) format = { contentType: "video/3gpp", extension: "3gp" };
      else if (/^(isom|iso[2-9]|mp4[12]|avc1|M4V |MSNV|dash)$/.test(brand)) {
        format = { contentType: "video/mp4", extension: "mp4" };
      }
    }
    if (kind === "moov" && size > header) moov = true;
    if (kind === "mdat" && size > header) mdat = true;
    offset += size;
    if (offset === bytes.length) return moov && mdat ? format ?? null : null;
  }
  return null;
}

function isWebm(bytes: Buffer) {
  if (bytes.length < 16 || bytes.readUInt32BE(0) !== 0x1a45dfa3) return false;
  // A WebM EBML header identifies its document type. MKV uses a different type.
  const header = bytes.subarray(4, Math.min(bytes.length, 4096));
  const docType = Buffer.from([0x42, 0x82, 0x84, 0x77, 0x65, 0x62, 0x6d]);
  const segment = header.indexOf(Buffer.from([0x18, 0x53, 0x80, 0x67]));
  const typePosition = header.indexOf(docType);
  return typePosition >= 0 && segment > typePosition;
}

type SlideMedia =
  | { contentType: string; extension: string; bytes: Buffer; mediaType: "image" | "video" }
  | { error: string; status: 413 | 415 };

export async function validateSlideMedia(bytes: Buffer): Promise<SlideMedia> {
  const video = isoVideoFormat(bytes) ?? (isWebm(bytes) ? { contentType: "video/webm", extension: "webm" } : null);
  if (video) return { ...video, bytes, mediaType: "video" as const };

  if (bytes.length > slideMediaLimits.image) {
    return { error: "Фото должно быть до 15 МиБ. Для видео используйте MP4, MOV, WebM или 3GP.", status: 413 };
  }
  try {
    const image = sharp(bytes, { limitInputPixels: maxImagePixels });
    const metadata = await image.metadata();
    if (!metadata.width || !metadata.height || metadata.width * metadata.height > maxImagePixels) {
      return { error: "Разрешение фото превышает 40 мегапикселей.", status: 413 };
    }

    const format = metadata.format;
    switch (format) {
      case "jpeg":
      case "png":
      case "webp":
      case "gif": {
        const [contentType, extension] = imageFormats[format];
        return { contentType, extension, bytes, mediaType: "image" as const };
      }
      case "heif":
        if (metadata.compression === "av1") {
          return { contentType: "image/avif", extension: "avif", bytes, mediaType: "image" as const };
        }
        // HEIC is not consistently displayed by storefront browsers.
        const jpeg = await image.rotate().resize({ width: 4096, height: 4096, fit: "inside", withoutEnlargement: true }).jpeg({ quality: 90 }).toBuffer();
        if (jpeg.length <= slideMediaLimits.image) {
          return { contentType: "image/jpeg", extension: "jpg", bytes: jpeg, mediaType: "image" as const };
        }
        return { error: "После преобразования фото превышает 15 МиБ.", status: 413 };
    }
  } catch {
    // Invalid/unsupported image data includes HEIC that cannot be decoded by this runtime.
  }
  return { error: "Формат не поддерживается или файл повреждён. Сохраните фото как JPG или PNG, видео как MP4 (H.264).", status: 415 };
}
