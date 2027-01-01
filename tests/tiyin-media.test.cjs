const { strict: assert } = require("node:assert");
const { readFile, mkdtemp, rm } = require("node:fs/promises");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const { execFile, spawnSync } = require("node:child_process");
const { promisify } = require("node:util");
const { test } = require("node:test");
const { PGlite } = require("@electric-sql/pglite");
const sharp = require("sharp");
const { photoVariants, videoVariants, inspectVideo } = require("../lib/storefrontVariants.cjs");

const run = promisify(execFile);
const first = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
const second = "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb";
const worker = "cccccccc-cccc-cccc-cccc-cccccccccccc";
const file = "dddddddd-dddd-dddd-dddd-dddddddddddd";
const bucket = "tiyin-media";
const firstPath = `${first}/products/${file}.jpg`;
const firstVariant = `${first}/products/${file}.v1.w600-600.webp`;
const secondPath = `${second}/products/${file}.jpg`;

test("media queue isolates roles, rejects cross-business paths, fences stale attempts and guards Storage", async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      CREATE ROLE anon;
      CREATE ROLE authenticated;
      CREATE SCHEMA auth;
      CREATE TABLE auth.users(id uuid PRIMARY KEY);
      CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS
        $$ SELECT nullif(current_setting('test.user_id', true), '')::uuid $$;
      CREATE SCHEMA storage;
      CREATE TABLE storage.objects(id uuid DEFAULT gen_random_uuid(), bucket_id text, name text,
        created_at timestamptz DEFAULT now(), UNIQUE(bucket_id, name));
      ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
      GRANT USAGE ON SCHEMA storage TO authenticated;
      GRANT SELECT, INSERT, UPDATE, DELETE ON storage.objects TO authenticated;
      CREATE POLICY tiyin_media_read_guard ON storage.objects AS RESTRICTIVE FOR SELECT TO PUBLIC
        USING (bucket_id IS DISTINCT FROM 'tiyin-media');
      CREATE POLICY tiyin_media_insert_guard ON storage.objects AS RESTRICTIVE FOR INSERT TO PUBLIC
        WITH CHECK (bucket_id IS DISTINCT FROM 'tiyin-media');
      CREATE POLICY test_broad ON storage.objects FOR ALL TO authenticated USING (true) WITH CHECK (true);
    `);
    for (const file of ["tiyin_media_queue.sql", "tiyin_media_storage_worker.sql", "tiyin_media_storage_worker.sql"]) {
      await db.exec(await readFile(join(__dirname, "../supabase", file), "utf8"));
    }
    await db.query("INSERT INTO auth.users VALUES ($1)", [worker]);
    await db.query("INSERT INTO tiyin_media.storage_worker(user_id) VALUES ($1)", [worker]);
    await db.query("INSERT INTO storage.objects(bucket_id,name) VALUES ($1,$2),($1,$3),('private','receipt.jpg')",
      [bucket, firstPath, secondPath]);

    await db.exec("SET ROLE tiyin_media_producer");
    const enqueue = (business, path) => db.query("SELECT tiyin_media.enqueue($1,$2,$3) AS queued", [business, bucket, path]);
    await assert.rejects(enqueue(first, secondPath), /check constraint/);
    assert.equal((await enqueue(first, firstPath)).rows[0].queued, true);
    assert.equal((await enqueue(first, firstPath)).rows[0].queued, false);
    await assert.rejects(db.query("SELECT * FROM tiyin_media.claim()"), /permission denied/);
    await db.exec("RESET ROLE; SET ROLE tiyin_media_worker");
    const claim = async () => (await db.query("SELECT * FROM tiyin_media.claim()")).rows;
    const [job] = await claim();
    assert.equal(job.path, firstPath);
    assert.equal((await claim()).length, 0);
    await assert.rejects(db.query("SELECT * FROM tiyin_media.jobs"), /permission denied/);
    await db.exec("RESET ROLE; SET ROLE authenticated");
    await db.query("SELECT set_config('test.user_id',$1,false)", [worker]);
    assert.deepEqual((await db.query("SELECT name FROM storage.objects")).rows, [{ name: firstPath }]);
    await db.query("INSERT INTO storage.objects(bucket_id,name) VALUES ($1,$2)", [bucket, firstVariant]);
    await assert.rejects(db.query("INSERT INTO storage.objects(bucket_id,name) VALUES ($1,$2)",
      [bucket, firstPath]), /row-level security/);
    await assert.rejects(db.query("INSERT INTO storage.objects(bucket_id,name) VALUES ('private','other.jpg')"), /row-level security/);
    assert.equal((await db.query("DELETE FROM storage.objects WHERE name=$1 RETURNING name", [firstVariant])).rows.length, 0);
    await db.exec("RESET ROLE");
    await db.query("UPDATE tiyin_media.jobs SET lease_until = now() - interval '1 minute'");
    await db.exec("SET ROLE tiyin_media_worker");
    const [retried] = await claim();
    assert.equal(retried.attempts, 2);
    assert.notEqual(retried.attempt_id, job.attempt_id);
    const finish = (attempt) => db.query("SELECT tiyin_media.finish($1,$2,NULL,false,100,42,1,'[]') AS accepted",
      [job.id, attempt]);
    assert.equal((await finish(job.attempt_id)).rows[0].accepted, false);
    assert.equal((await finish(retried.attempt_id)).rows[0].accepted, true);
    await db.exec("RESET ROLE; SET ROLE authenticated");
    assert.deepEqual((await db.query("SELECT name FROM storage.objects")).rows, []);
    await db.exec("RESET ROLE");
    await db.query("UPDATE storage.objects SET created_at = now() - interval '2 minutes'");
    await db.exec("INSERT INTO tiyin_media.reconcile_cursor(created_at,object_id) VALUES ('2020-01-01','00000000-0000-0000-0000-000000000000')");
    await db.exec("SET ROLE tiyin_media_worker");
    assert.equal((await db.query("SELECT tiyin_media.reconcile() AS queued")).rows[0].queued, 1);
    assert.equal((await db.query("SELECT tiyin_media.reconcile() AS queued")).rows[0].queued, 0);
    assert.equal((await claim())[0].path, secondPath);
  } finally {
    await db.close();
  }
});

test("photo derivatives preserve size bounds and v1 suffixes", async () => {
  const photo = await sharp({ create: { width: 1800, height: 900, channels: 3, background: "#57a8dd" } }).jpeg().toBuffer();
  const variants = await photoVariants(photo);
  assert.deepEqual(variants.map((part) => part.suffix), ["w600-600.webp", "w1600-1600.webp"]);
  assert.equal((await sharp(variants[1].bytes).metadata()).height, 800);
});

test("FFmpeg produces browser-compatible video and poster from a synthetic fixture",
  { skip: spawnSync("ffmpeg", ["-version"]).status !== 0 }, async () => {
    const dir = await mkdtemp(join(tmpdir(), "media-test-"));
    try {
      const input = join(dir, "source.mp4");
      await run("ffmpeg", ["-nostdin", "-v", "error", "-f", "lavfi", "-i", "color=size=720x480:rate=10",
        "-t", "1", "-c:v", "libx264", "-threads", "1", input]);
      const variants = await videoVariants(await readFile(input), { threads: 1, validate: inspectVideo });
      assert.deepEqual(variants.map((part) => part.contentType), ["video/mp4", "image/webp"]);
      assert.equal(variants[0].bytes.toString("ascii", 4, 8), "ftyp");
      assert.equal((await sharp(variants[1].bytes).metadata()).width, 600);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
