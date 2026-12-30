const { Client } = require("pg");
const { createClient } = require("@supabase/supabase-js");
const sharp = require("sharp");
const { createServer } = require("node:http");
const { performance } = require("node:perf_hooks");
const { photoVariants, videoVariants, inspectVideo } = require("../../lib/storefrontVariants.cjs");

const imageBucket = "tiyin-media";
const MiB = 1024 * 1024;
const retryInterval = 60_000;
const reconcileInterval = 300_000;

class MediaFailure extends Error {
  constructor(code, retryable = false) {
    super(code);
    this.retryable = retryable;
  }
}

async function readOriginal(url, headers, limit, signal) {
  const response = await fetch(url, { headers, redirect: "error", signal: AbortSignal.any([signal, AbortSignal.timeout(30_000)]) });
  if (!response.ok) {
    await response.body?.cancel();
    throw new MediaFailure("storage_read", response.status !== 404);
  }
  if (!response.body) throw new MediaFailure("empty_source");
  if (Number(response.headers.get("content-length")) > limit) {
    await response.body.cancel();
    throw new MediaFailure("source_too_large");
  }
  const chunks = [];
  let length = 0;
  for await (const chunk of response.body) {
    length += chunk.length;
    if (length > limit) throw new MediaFailure("source_too_large");
    chunks.push(chunk);
  }
  if (!length) throw new MediaFailure("empty_source");
  return Buffer.concat(chunks, length);
}

async function processJob(job, storage, storageUrl, apiKey, signal, usage) {
  let { data: { session } } = await storage.auth.getSession();
  if (!session) {
    const login = await storage.auth.signInWithPassword({
      email: process.env.TIYIN_MEDIA_STORAGE_EMAIL, password: process.env.TIYIN_MEDIA_STORAGE_PASSWORD,
    });
    session = login.data.session;
    if (login.error || !session) throw new MediaFailure("storage_auth", true);
  }
  const video = job.bucket === "tiyin-storefront-video";
  const object = [job.bucket, ...job.path.split("/")].map(encodeURIComponent).join("/");
  const original = await readOriginal(new URL(`/storage/v1/object/authenticated/${object}`, storageUrl), {
    apikey: apiKey, Authorization: `Bearer ${session.access_token}`,
  }, (video ? 50 : 30) * MiB, signal);
  usage.input = original.length;

  let variants;
  try {
    variants = video
      ? await videoVariants(original, { signal, threads: 1, validate: inspectVideo })
      : await photoVariants(original, { storefrontOnly: true });
  } catch (error) {
    if (signal.aborted) throw signal.reason;
    if (error.code === "ENOENT" || error.code === "ENOSPC") throw new MediaFailure("worker_runtime", true);
    throw new MediaFailure(error.killed ? "encode_timeout" : "invalid_media");
  }

  const stem = job.path.slice(0, job.path.lastIndexOf("."));
  const outputs = [];
  for (const variant of variants) {
    signal.throwIfAborted();
    const bucket = variant.suffix === "poster.webp" ? imageBucket : job.bucket;
    const path = `${stem}.${job.profile}.${variant.suffix}`;
    const { error } = await storage.storage.from(bucket).upload(path, variant.bytes, {
      upsert: false, cacheControl: "31536000", contentType: variant.contentType,
    });
    if (error) {
      // A previous attempt may already have written this immutable variant.
      const duplicate = String(error.statusCode ?? error.status) === "409"
        || ["Duplicate", "ResourceAlreadyExists", "KeyAlreadyExists"].includes(error.code ?? error.error);
      if (!duplicate) throw new MediaFailure("storage_write", true);
    } else {
      usage.output += variant.bytes.length;
    }
    outputs.push({ bucket, path, size: variant.bytes.length, content_type: variant.contentType });
  }
  return outputs;
}

async function main() {
  const storageUrl = new URL(process.env.TIYIN_MEDIA_SUPABASE_URL);
  const apiKey = process.env.TIYIN_MEDIA_SUPABASE_ANON_KEY;
  const database = process.env.TIYIN_MEDIA_WORKER_DATABASE_URL;
  if (!apiKey || !database || !process.env.TIYIN_MEDIA_STORAGE_EMAIL || !process.env.TIYIN_MEDIA_STORAGE_PASSWORD) {
    throw new Error("Missing configuration");
  }
  sharp.concurrency(1);
  sharp.cache(false);

  let running = true;
  let ready = false;
  let current;
  let wake;
  let notified = false;
  let lastResult = null;
  let scanAt = 0;

  const storage = createClient(storageUrl.href, apiKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch: (input, init) => fetch(input, {
      ...init, redirect: "error",
      signal: current
        ? AbortSignal.any([current.signal, AbortSignal.timeout(30_000)])
        : AbortSignal.timeout(30_000),
    }) },
  });

  const notify = () => { notified = true; wake?.(); };
  async function wait(ms) {
    if (!notified) await new Promise((resolve) => {
      const timer = setTimeout(() => wake(), ms);
      wake = () => { clearTimeout(timer); resolve(); };
    });
    wake = undefined;
    notified = false;
  }

  const server = createServer(async (request, response) => {
    if (request.method !== "GET" || request.url !== "/healthz") {
      response.writeHead(404).end();
      return;
    }
    response.writeHead(ready ? 200 : 503, { "Content-Type": "application/json", "Cache-Control": "no-store" });
    response.end(JSON.stringify({ ready, working: Boolean(current), lastResult }));
  }).listen(8080, "0.0.0.0");
  const stop = () => { running = false; current?.abort(new MediaFailure("shutdown", true)); notify(); server.close(); };
  for (const event of ["SIGINT", "SIGTERM"]) process.once(event, stop);

  while (running) {
    const client = new Client({ connectionString: database, connectionTimeoutMillis: 5_000,
      statement_timeout: 8_000, query_timeout: 10_000, keepAlive: true });
    client.on("notification", notify);
    let disconnected = false;
    client.on("error", () => {
      disconnected = true;
      ready = false;
      current?.abort(new MediaFailure("queue_disconnected", true));
      notify();
    });
    try {
      await client.connect();
      await client.query("LISTEN tiyin_media_jobs");
      while (running && !disconnected) {
        if (Date.now() >= scanAt) {
          scanAt = Date.now() + reconcileInterval;
          await client.query("SELECT tiyin_media.reconcile()");
          const { rows } = await client.query("SELECT * FROM tiyin_media.queue_health()");
          console.log(JSON.stringify({ event: "media_queue", ...rows[0] }));
        }
        const { rows: [job] } = await client.query("SELECT * FROM tiyin_media.claim()");
        if (!running || disconnected) break;
        ready = true;
        if (!job) { await wait(retryInterval); continue; }
        const controller = new AbortController();
        current = controller;
        const started = performance.now();
        const usage = { input: 0, output: 0 };
        let failure;
        let outputs;
        let renewing;
        const heartbeat = setInterval(() => {
          renewing = client.query("SELECT tiyin_media.renew($1, $2) AS held", [job.id, job.attempt_id])
            .then(({ rows }) => {
              if (!rows[0].held) controller.abort(new MediaFailure("lease_lost", true));
            })
            .catch(() => controller.abort(new MediaFailure("queue_disconnected", true)));
        }, 25_000);
        try {
          outputs = await processJob(job, storage, storageUrl, apiKey, controller.signal, usage);
        } catch (error) {
          const cause = controller.signal.aborted ? controller.signal.reason : error;
          failure = cause instanceof MediaFailure ? cause : new MediaFailure("processing_unavailable", true);
        } finally {
          clearInterval(heartbeat);
          await renewing;
          current = undefined;
        }
        const elapsed = Math.round(performance.now() - started);
        const { rows: [finish] } = await client.query(
          "SELECT tiyin_media.finish($1,$2,$3,$4,$5,$6,$7,$8) AS accepted",
          [job.id, job.attempt_id, failure?.message ?? null, failure?.retryable ?? false,
            usage.input, usage.output, elapsed, JSON.stringify(outputs ?? [])],
        );
        lastResult = { code: finish.accepted ? failure?.message ?? "done" : "lease_lost", elapsed_ms: elapsed };
        console.log(JSON.stringify({ event: "media_job", ...lastResult, input_bytes: usage.input, output_bytes: usage.output }));
      }
    } catch {
      if (running) console.error(JSON.stringify({ event: "media_queue_unavailable" }));
    } finally {
      ready = false;
      await client.end().catch(() => {});
    }
    if (running) { notified = false; await wait(5_000); }
  }
}

if (require.main === module) main().catch(() => {
  console.error(JSON.stringify({ event: "media_startup_failed" }));
  process.exit(1);
});
module.exports = { processJob };
