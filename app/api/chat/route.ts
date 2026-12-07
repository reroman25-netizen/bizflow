import { NextRequest, NextResponse } from "next/server";
import { activeSession, resolveOrderBusiness, sameOrigin, uuid } from "@/lib/orderAccess";
import { runAiEngine } from "@/lib/aiEngine";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  if (!sameOrigin(req)) return NextResponse.json({ reply: "Недопустимый источник запроса" }, { status: 403 });
  try {
    const body = await req.json();
    const businessId = String(body.businessId || "");
    const message = String(body.message || "").trim();
    const sessionId = String(body.sessionId || "web-guest");

    if (!businessId || !message) {
      return NextResponse.json({ reply: "Напишите ваш вопрос, я с радостью помогу!" });
    }

    const business = await resolveOrderBusiness(body.slug, businessId);
    const orderSession = business && await activeSession(req, business.id);
    if (!orderSession || typeof body.requestId !== "string" || !uuid.test(body.requestId)) {
      return NextResponse.json({ reply: "Откройте чат из витрины." }, { status: 403 });
    }
    const result = await runAiEngine({
      orderAccess: { session: orderSession, requestId: body.requestId },
      businessId,
      channel: "web",
      externalUserId: sessionId,
      clientName: body.clientName ? String(body.clientName) : undefined,
      message,
    });

    return NextResponse.json({
      reply: result.reply || "Диалог передан менеджеру.",
      conversationId: result.conversationId,
      orderCreated: result.orderCreated || null,
    });
  } catch {
    return NextResponse.json(
      { reply: "Ошибка сервера. Попробуйте еще раз чуть позже." },
      { status: 500 }
    );
  }
}
