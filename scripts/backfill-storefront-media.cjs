const { parseArgs } = require("node:util");
const { createClient } = require("@supabase/supabase-js");
const { enqueueMedia } = require("../lib/tiyinMediaQueue.cjs");
const { storeVariants } = require("../lib/storefrontVariants.cjs");
const { values } = parseArgs({ options: {
  business: { type: "string" }, apply: { type: "boolean" },
  after: { type: "string", default: "" }, video: { type: "boolean" }, limit: { type: "string", default: "25" },
} });
const uuid = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i;
const original = values.video
  ? /^([\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12})\.(mp4|mov|webm|3gp)$/i
  : /^([\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12})\.(jpe?g|png|webp|gif|avif)$/i;
const bucket = values.video ? "tiyin-storefront-video" : "tiyin-media";

async function main() {
  const limit = Number(values.limit);
  if (!uuid.test(values.business ?? "") || !Number.isInteger(limit) || limit < 1 || limit > 100)
    throw Error("Specify a business UUID and a batch limit between 1 and 100.");
  const useService = process.env.TIYIN_MEDIA_SERVICE === "1";
  if (values.apply && !useService && process.env.TIYIN_MEDIA_PROCESSING !== "1")
    throw Error("Enable processing only on the approved Kazakhstan media worker.");
  const client = createClient(
    process.env.SUPABASE_INTERNAL_URL || process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.SUPABASE_SERVICE_ROLE_KEY,
    { auth: { persistSession: false, autoRefreshToken: false } },
  );
  const storage = client.storage.from(bucket);
  const batch = [];
  for (const folder of values.video ? ["slides"] : ["covers", "logos", "products", "slides"]) {
    const directory = values.business + "/" + folder;
    const files = [];
    for (let offset = 0; ; offset += 100) {
      const { data, error } = await storage.list(directory, { limit: 100, offset, sortBy: { column: "name", order: "asc" } });
      if (error) throw Error("Failed to list media for the selected business.");
      files.push(...data.map(({ name }) => name));
      if (data.length < 100) break;
    }
    for (const name of files) {
      const path = directory + "/" + name;
      const stem = original.exec(name)?.[1];
      if (path <= values.after || !stem || batch.length >= limit) continue;
      const optimized = !values.video && [600, 1600].every((size) =>
        files.some((file) => file.startsWith(`${stem}.v1.w${size}-`) && file.endsWith(".webp")),
      );
      if (!optimized) batch.push(path);
    }
    if (batch.length >= limit) break;
  }
  let queued = 0;
  let converted = 0;
  let skipped = 0;
  let failed = 0;
  if (values.apply) {
    for (const path of batch) {
      try {
        if (useService) {
          if (await enqueueMedia(values.business, bucket, path)) queued++;
          else skipped++;
          continue;
        }
        const { data, error } = await storage.download(path);
        if (error || !data || data.size > (values.video ? 50 : 30) * 1024 * 1024) throw Error();
        const outputs = await storeVariants(client, bucket, path, Buffer.from(await data.arrayBuffer()));
        if (outputs) converted++;
        else skipped++;
      } catch {
        failed++;
        console.error("Retry with a new pass:", path);
      }
    }
  }
  console.log(JSON.stringify({ mode: values.apply ? "apply" : "dry-run", candidates: batch.length,
    queued, converted, skipped, failed, after: batch.at(-1) ?? values.after }));
  if (failed) process.exitCode = 1;
}
main().catch((error) => { console.error(error.message); process.exitCode = 1; });
