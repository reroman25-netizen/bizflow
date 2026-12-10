const bytesPerMiB = 1024 * 1024;

export const businessMediaLimits = {
  logos: 20 * bytesPerMiB,
  products: 20 * bytesPerMiB,
  covers: 30 * bytesPerMiB,
} as const;

export const slideMediaLimits = {
  image: 15 * bytesPerMiB,
  video: 50 * bytesPerMiB,
} as const;
