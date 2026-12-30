import { verifyBusinessOwnerRequest } from "@/lib/supabaseAdmin";

export const dynamic = "force-dynamic";
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const shortAddress = /^[a-z0-9][a-z0-9-]{0,38}[a-z0-9]$/;
const message = (error: string, status: number) => Response.json({ error }, { status });

async function route(req: Request) {
  try {
    const owner = await verifyBusinessOwnerRequest(req.headers.get("authorization"));
    if (!owner.ok) return message("Войдите в кабинет повторно.", 401);
    if (!owner.business.is_active || owner.business.id !== req.headers.get("x-tiyin-business"))
      return message("Витрина не найдена.", 404);
    const app = new URL(req.url).searchParams.get("app");
    if (!app || !uuid.test(app)) return message("Витрина не найдена.", 404);
    let slug: string | null = null;
    if (req.method === "PUT") {
      const body = await req.json().catch(() => null);
      if (typeof body?.slug !== "string" || !shortAddress.test(body.slug))
        return message("Укажите от 2 до 40 символов. Используйте латиницу, цифры и дефисы внутри адреса.", 400);
      slug = body.slug;
    }
    const { data, error } = await owner.admin.rpc("tiyin_storefront_address", {
      p_actor: owner.user.id, p_business: owner.business.id, p_app: app, p_slug: slug,
    });
    if (error?.code === "23505") return message("Этот адрес уже занят.", 409);
    if (error?.code === "22023") return message("Этот адрес зарезервирован. Выберите другой.", 400);
    if (error) return message("Короткий адрес временно недоступен.", 503);
    if (!data) return message("Витрина не найдена.", 404);
    return Response.json(data, { headers: { "Cache-Control": "private, no-store" } });
  } catch {
    return message("Короткий адрес временно недоступен.", 503);
  }
}
export { route as GET, route as PUT };
