// Read-only inventory for the disposable stage 4 database.
const { Client } = require("pg");

function inspect(design, catalog, stored) {
  const issues = [];
  let mapped = 0;
  if (design.pages.length !== 1) issues.push("Многостраничное меню требует отдельного сопоставления");
  if (design.pages.some((page) => page.hidden || page.label))
    issues.push("Скрытые страницы и пользовательские подписи меню требуют проверки");
  if (design.shortcuts) issues.push("Настройки старых ярлыков меню требуют ручного переноса");
  const categories = new Set(catalog.flatMap(section =>
    section.categories.filter((name) => section.categoryIds?.[name])));
  const slideKeys = new Set(catalog.flatMap(section => section.slides.map(slide => slide.key)));
  const slideAssets = new Set(catalog.flatMap(section => section.slides.map(slide => slide.id)));
  for (const [page, {blocks}] of design.pages.entries()) {
    for (const [index, block] of blocks.entries()) {
      const place = (page + 1) + "." + (index + 1);
      if (block.group) {
        for (const item of block.group.items) {
          if (item.caption || item.ratio !== undefined)
            issues.push(place + " · Индивидуальная подпись или пропорция карточки");
          if (block.group.type === "categories" && !categories.has(item.id))
            issues.push(place + " · Позиция категории без стабильного UUID");
          if (block.group.type === "slides" || block.group.type === "gallery") {
            if (item.librarySlide ? !slideKeys.has(item.librarySlide) : !slideAssets.has(item.id))
              issues.push(place + " · Медиаресурс без ссылки на материал каталога");
          }
        }
        mapped++;
      } else if (block.kind === "product" && block.product) {
        issues.push(place + " · Индивидуальную подпись товара нужно сверить с карточкой");
      } else if (["cover","image","slide"].includes(block.kind)) {
        if (slideAssets.has(block.media)) mapped++;
        else issues.push(place + " · Обложка, фото или слайд вне каталога");
        if (block.text) issues.push(place + " · Подпись медиаблока требует проверки");
      } else {
        issues.push(place + " · Текстовый блок или отдельный заголовок");
      }
    }
  }
  return {
    compositionRevision: stored?.revision ?? null,
    compatibleBlocks: mapped,
    review: issues,
  };
}
async function main() {
  const db = new Client({connectionString:"postgresql://postgres@127.0.0.1:55463/blocks_stage3"});
  await db.connect();
  try {
    await db.query("begin read only");
    const {rows} = await db.query(`
      select a.id,a.name,a.settings->'blocksStudio' stored,d.document,
        coalesce(c.sections,'[]'::jsonb) catalog
      from tiyin_apps.apps a
      left join tiyin_apps.catalog_sections c on c.business_id=a.business_id
      join lateral (
        select document from tiyin_apps.designs
        where (business_id,app_id)=(a.business_id,a.id) and state='published'
        order by revision desc limit 1
      ) d on true order by a.name,a.id
    `);
    process.stdout.write(JSON.stringify(rows.map(({id,name,document,catalog,stored}) =>
      ({id,name,...inspect(document,catalog,stored)})),null,2)+"\n");
  } finally {
    await db.end();
  }
}
if (require.main===module) main().catch(error=>{ console.error(error.message);process.exitCode=1; });
