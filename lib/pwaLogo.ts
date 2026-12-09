import { businessMediaLimits } from "./businessMediaLimits";

export const maxPwaLogoBytes = businessMediaLimits.logos;

export function pwaLogoFormat(bytes: Uint8Array) {
  if ([137, 80, 78, 71, 13, 10, 26, 10].every((byte, index) => bytes[index] === byte)) {
    return { type: "image/png", extension: "png" };
  }
  if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) {
    return { type: "image/jpeg", extension: "jpg" };
  }
  if ([82, 73, 70, 70].every((byte, index) => bytes[index] === byte) &&
      [87, 69, 66, 80].every((byte, index) => bytes[index + 8] === byte)) {
    return { type: "image/webp", extension: "webp" };
  }
  return null;
}

export function publicPwaLogoObjectPath(value: string, businessId: string) {
  try {
    const url = new URL(value);
    if ((url.protocol !== "https:" && url.protocol !== "http:") || url.username || url.password) {
      return null;
    }
    const prefix = `/storage/v1/object/public/tiyin-media/${encodeURIComponent(businessId)}/logos/`;
    const filename = url.pathname.slice(prefix.length);
    return url.pathname.startsWith(prefix) && /^[a-zA-Z0-9_.-]+$/.test(filename)
      ? url.pathname
      : null;
  } catch {
    return null;
  }
}
