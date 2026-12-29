// Local Supabase Storage bootstrap. The app uses the ordinary Storage API.
const { Client } = require("pg");
const { readFileSync } = require("node:fs");
const base = "http://127.0.0.1:3233";

async function run() {
  if (process.env.TIYIN_BLOCKS_STUDIO_STAGE_6 !== "1" ||
      process.env.NEXT_PUBLIC_SUPABASE_URL !== base ||
      !process.env.BLOCKS_STAGE3_FIXTURE) throw Error("Isolated Storage fixture required");
  const db = new Client({ connectionString: "postgresql://postgres@127.0.0.1:55463/blocks_stage3" });
  await db.connect();
  try {
    if (!(await db.query("select to_regprocedure('public.blocks_test_uid()') as marker")).rows[0].marker)
      throw Error("Unexpected database");
    if (process.argv[2] === "prepare") {
      await db.query(`
        create schema storage;
        create schema if not exists extensions;
        create extension if not exists "uuid-ossp" schema extensions;
        grant usage on schema auth,storage,extensions to authenticated,anon,service_role;
        alter table public.businesses add column cover_url text, add column pwa_short_name text,
          add column pwa_enabled boolean default true, add column brand_color text;
      `);
      return;
    }
    await db.query(`
      grant select,insert,update,delete on storage.objects to authenticated;
      grant all on storage.objects,storage.buckets to service_role;
    `);
    await db.query(readFileSync("supabase/tiyin_media_storage.sql", "utf8"));
    await db.query(`
      insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
      values ('tiyin-storefront-video','tiyin-storefront-video',true,52428800,
        array['video/mp4','video/quicktime','video/webm','video/3gpp']);
    `);
    const { assets, businesses } = JSON.parse(readFileSync(process.env.BLOCKS_STAGE3_FIXTURE, "utf8"));
    for (const asset of assets) {
      const object = [asset.bucket, asset.business, asset.folder, asset.key].join("/");
      const response = await fetch(base + "/storage/v1/object/" + object, {
        method: "POST",
        headers: {
          authorization: "Bearer " + process.env.SUPABASE_SERVICE_ROLE_KEY,
          "content-type": asset.key.endsWith(".mp4") ? "video/mp4" : "image/webp",
        },
        body: readFileSync("public/blocks-studio/" + asset.file),
      });
      if (!response.ok) throw Error("Storage upload failed: " + response.status + " " + await response.text());
    }

    // The migration fixture has a public editable app with both real photo
    // and video references, and a separate legacy design with free text.
    const cafe = businesses.find((business) => business.key === "cafe");
    const sections = (await db.query("select sections from tiyin_apps.catalog_sections where business_id=$1", [cafe.id])).rows[0].sections;
    const [photo, video] = [sections[0].slides[0], sections[0].slides.at(-1)];
    const document = (await db.query("select document from tiyin_apps.designs where app_id=$1", [cafe.app])).rows[0].document;
    document.pages[0].blocks = [
      { kind: "section", text: "Обновления кафе", group: {
        type: "slides", layout: "rail", size: 1, hideTitle: false, ratio: 3,
        items: [photo, video].map((slide) => ({ id: slide.id, librarySlide: slide.key })),
      } },
      { kind: "section", text: "Разделы", group: {
        type: "categories", layout: "rail", size: 1, hideTitle: false, items: [{ id: "Популярное" }],
      } },
    ];
    await db.query("update tiyin_apps.designs set document=$2 where app_id=$1 and state='published'", [cafe.app, document]);
    // The company route checks public business visibility and a trusted binding.
    await db.query("grant select (id,slug,is_active,name,logo_url) on public.businesses to anon");
    await db.query("create policy blocks_test_active_business on public.businesses for select to anon using (is_active)");
    await db.query(readFileSync("supabase/apps/blocks_studio_release.sql", "utf8"));
  } finally {
    await db.end();
  }
}
run().catch((error) => { console.error(error.message); process.exitCode = 1; });
