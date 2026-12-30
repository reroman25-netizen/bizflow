const sharp = require("sharp");
const { execFile } = require("node:child_process");
const { promisify } = require("node:util");
const { mkdtemp, readFile, rm, writeFile } = require("node:fs/promises");
const { tmpdir } = require("node:os");
const { join } = require("node:path");

const run = promisify(execFile);
const version = "v1";
const options = { upsert: false, cacheControl: "31536000" };

async function photoVariants(bytes) {
  const image = sharp(bytes, { limitInputPixels: 40_000_000 });
  const metadata = await image.metadata();
  // Preserve animation through the original for formats with multiple frames.
  if ((metadata.pages ?? 1) > 1) return [];
  const variants = [];
  for (const bound of [600, 1600]) {
    const { data, info } = await image.clone().rotate()
      .resize({ width: bound, height: bound, fit: "inside", withoutEnlargement: true })
      .webp({ quality: 85 }).toBuffer({ resolveWithObject: true });
    variants.push({ suffix: `w${bound}-${info.width}.webp`, bytes: data, contentType: "image/webp" });
  }
  return variants;
}

async function videoVariants(bytes) {
  const dir = await mkdtemp(join(tmpdir(), "tiyin-video-"));
  try {
    const input = join(dir, "input");
    const mp4 = join(dir, "video.mp4");
    const poster = join(dir, "poster.webp");
    await writeFile(input, bytes);
    const ffmpegOptions = { timeout: 90_000, maxBuffer: 512_000 };
    const container = bytes.readUInt32BE(0) === 0x1a45dfa3 ? "matroska" : "mov";
    await run("ffmpeg", [
      "-nostdin", "-v", "error", "-protocol_whitelist", "file", "-max_alloc", "134217728",
      "-filter_threads", "1", "-threads", "2", "-f", container, "-i", input, "-map", "0:v:0", "-map", "0:a:0?",
      "-vf", "scale=w='min(1280,iw)':h='min(1280,ih)':force_original_aspect_ratio=decrease:force_divisible_by=2,setsar=1",
      "-c:v", "libx264", "-pix_fmt", "yuv420p", "-preset", "fast", "-threads", "2",
      "-crf", "22", "-maxrate", "1800k", "-bufsize", "3600k",
      "-c:a", "aac", "-b:a", "96k", "-movflags", "+faststart", mp4,
    ], ffmpegOptions);
    await run("ffmpeg", [
      "-nostdin", "-v", "error", "-protocol_whitelist", "file", "-i", mp4,
      "-vf", "scale='min(600,iw)':-2", "-frames:v", "1", "-c:v", "libwebp",
      "-quality", "78", poster,
    ], ffmpegOptions);
    return [
      { suffix: "video.mp4", bytes: await readFile(mp4), contentType: "video/mp4" },
      { suffix: "poster.webp", bytes: await readFile(poster), contentType: "image/webp" },
    ];
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

async function storeVariants(client, bucket, path, bytes) {
  const video = bucket === "tiyin-storefront-video";
  const variants = await (video ? videoVariants(bytes) : photoVariants(bytes));
  const stem = path.slice(0, path.lastIndexOf("."));
  for (const { suffix, bytes, contentType } of variants) {
    const destination = suffix === "poster.webp" ? "tiyin-media" : bucket;
    const { error } = await client.storage.from(destination).upload(
      `${stem}.${version}.${suffix}`, bytes, { ...options, contentType },
    );
    if (error && error.status !== 409 && String(error.statusCode) !== "409" &&
        !["Duplicate", "ResourceAlreadyExists", "KeyAlreadyExists"].includes(error.code ?? error.error)) {
      throw error;
    }
  }
  return variants.length;
}
module.exports = { photoVariants, videoVariants, storeVariants };
