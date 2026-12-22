import { verifyBusinessOwnerRequest } from "@/lib/supabaseAdmin";
import { manifest } from "@/lib/appMedia.server";
import { parseParameters, parseVariantConfig } from "@/lib/catalogVariants";

export const dynamic = "force-dynamic";
const reply = (body: unknown, status = 200) =>
  Response.json(body, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });

async function handle(req: Request) {
  try {
    const owner = await verifyBusinessOwnerRequest(
      req.headers.get("authorization"),
    );
    if (!owner.ok) return reply({ error: owner.error }, 401);
    const business = req.headers.get("x-tiyin-business");
    if (owner.business.id !== business || owner.business.is_active !== true)
      return reply({ error: "Нет доступа к каталогу" }, 403);
    if (
      req.method === "GET" &&
      new URL(req.url).searchParams.get("action") === "products"
    )
      return await saveProduct(owner, null, null);
    let parameters = null,
      expected = null;
    if (req.method === "POST") {
      if (!req.headers.get("content-type")?.startsWith("application/json"))
        return reply({ error: "Неверный формат" }, 415);
      const raw = await req.text();
      if (raw.length > 112000)
        return reply({ error: "Слишком много данных" }, 413);
      let body;
      try {
        body = JSON.parse(raw);
      } catch {
        return reply({ error: "Неверный формат" }, 400);
      }
      if (body?.action === "product")
        return await saveProduct(owner, body.id, body.card);
      if (raw.length > 64000)
        return reply({ error: "Слишком много данных" }, 413);
      parameters = parseParameters(body?.parameters);
      expected = body?.expected;
      if (
        !parameters ||
        !Number.isInteger(expected) ||
        expected < 0 ||
        expected >= 2147483647
      )
        return reply({ error: "Проверьте параметры" }, 400);
    }
    const result = await owner.admin.rpc("tiyin_parameter_templates", {
      p_actor: owner.user.id,
      p_business: business,
      p_expected: expected,
      p_parameters: parameters,
    });
    if (result.error)
      return reply(
        {
          error:
            result.error.code === "P4090"
              ? "Библиотека изменилась. Откройте каталог заново."
              : "Библиотека параметров недоступна",
        },
        result.error.code === "P4090"
          ? 409
          : result.error.code === "42501"
            ? 403
            : 503,
      );
    return reply(result.data);
  } catch {
    return reply({ error: "Не удалось открыть библиотеку параметров" }, 503);
  }
}
async function saveProduct(
  owner: Extract<
    Awaited<ReturnType<typeof verifyBusinessOwnerRequest>>,
    { ok: true }
  >,
  id: unknown,
  input: unknown,
) {
  const business = owner.business.id;
  let card = null;
  if (input !== null) {
    if (
      !input ||
      typeof input !== "object" ||
      Array.isArray(input) ||
      (id !== null &&
        (typeof id !== "string" ||
          !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id)))
    )
      return reply({ error: "Некорректная карточка" }, 400);
    const p = input as Record<string, unknown>;
    const variants =
      p.catalog_variants === null
        ? null
        : parseVariantConfig(p.catalog_variants);
    const expected =
      p.expected_variants === null
        ? null
        : parseVariantConfig(p.expected_variants);
    const plain = (value: unknown, max: number) =>
      typeof value === "string" &&
      value.length <= max &&
      !/[<>\x00]/u.test(value);
    const integer = (value: unknown, max: number) =>
      typeof value === "number" &&
      Number.isSafeInteger(value) &&
      value >= 0 &&
      value <= max;
    if (
      (p.catalog_variants !== null && !variants) ||
      (p.expected_variants !== null && !expected) ||
      typeof p.name !== "string" ||
      !p.name.trim() ||
      !plain(p.name, 200) ||
      !plain(p.description, 5000) ||
      !plain(p.category, 160) ||
      !plain(p.duration_label, 160) ||
      !integer(p.price, 1e8) ||
      (p.old_price !== null &&
        (!integer(p.old_price, 1e8) ||
          Number(p.old_price) <= Number(p.price))) ||
      !integer(p.cashback_percent, 100) ||
      !["product", "service"].includes(String(p.item_type)) ||
      typeof p.catalog_pwa_available !== "boolean" ||
      (p.expected_available !== null &&
        typeof p.expected_available !== "boolean") ||
      typeof p.image_url !== "string" ||
      !Array.isArray(p.gallery_urls) ||
      p.gallery_urls.length > 20 ||
      !Array.isArray(p.badges) ||
      p.badges.length > 4 ||
      !p.badges.every((v) => ["hit", "new", "in_stock", "discount"].includes(v))
    )
      return reply({ error: "Проверьте поля карточки" }, 400);
    const urls = [
      p.image_url,
      ...p.gallery_urls,
      ...(variants?.variants.flatMap((v) => (v.photo ? [v.photo] : [])) ?? []),
    ].filter(Boolean);
    if (urls.length) {
      const allowed = new Set(
        (await manifest(owner.admin, business))
          .filter((a) => a.kind === "image")
          .map((a) => a.url),
      );
      if (urls.some((v) => typeof v !== "string" || !allowed.has(v)))
        return reply(
          { error: "Выберите фотографии из медиатеки вашего бизнеса" },
          400,
        );
    }
    card = {
      name: p.name.trim(),
      description: p.description,
      category: p.category,
      price: p.price,
      item_type: p.item_type,
      image_url: p.image_url,
      gallery_urls: p.gallery_urls,
      duration_label: p.duration_label,
      old_price: p.old_price,
      cashback_percent: p.cashback_percent,
      badges: p.badges,
      catalog_pwa_available: p.catalog_pwa_available,
      catalog_variants: variants,
      expected_variants: expected,
      expected_available: p.expected_available,
    };
  }
  const result = await owner.admin.rpc("tiyin_catalog_product", {
    p_actor: owner.user.id,
    p_business: business,
    p_product: id,
    p_card: card,
  });
  if (result.error) {
    const code = result.error.code;
    return reply(
      {
        error:
          code === "P4090"
            ? "Карточка изменена. Обновите каталог."
            : "Не удалось сохранить или открыть карточку",
      },
      code === "42501"
        ? 403
        : code === "P4090"
          ? 409
          : code === "P0002"
            ? 404
            : 503,
    );
  }
  return reply(result.data);
}
export const GET = handle;
export const POST = handle;
