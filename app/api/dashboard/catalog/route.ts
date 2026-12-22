import { verifyBusinessOwnerRequest } from "@/lib/supabaseAdmin";
import { parseParameters } from "@/lib/catalogVariants";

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
    let parameters = null,
      expected = null;
    if (req.method === "POST") {
      if (!req.headers.get("content-type")?.startsWith("application/json"))
        return reply({ error: "Неверный формат" }, 415);
      const raw = await req.text();
      if (raw.length > 64000)
        return reply({ error: "Слишком много данных" }, 413);
      let body;
      try {
        body = JSON.parse(raw);
      } catch {
        return reply({ error: "Неверный формат" }, 400);
      }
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
export const GET = handle;
export const POST = handle;
