import { NextRequest, NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";

export const dynamic = "force-dynamic";

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const rawRef = String(body?.ref || "direct").trim().toLowerCase();
    const cleanRef = rawRef.replace(/[^a-z0-9_-]/g, "").slice(0, 48) || "direct";

    if (body?.appId !== undefined) {
      if (typeof body.appId !== "string" || !UUID_RE.test(body.appId))
        return NextResponse.json({ ok: false }, { status: 400 });
      const { data, error } = await getSupabaseAdmin().rpc("tiyin_record_storefront_visit", {
        p_app: body.appId, p_ref: cleanRef,
      });
      if (error) return NextResponse.json({ ok: false }, { status: 503 });
      return NextResponse.json({ ok: data === true }, { status: data === true ? 200 : 404 });
    }
    const businessId = String(body?.businessId || "").trim();
    if (!UUID_RE.test(businessId)) return NextResponse.json({ ok: false }, { status: 400 });
    const admin = getSupabaseAdmin();
    await admin.from("business_visits").insert({
      business_id: businessId,
      ref_code: cleanRef,
    });

    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ ok: true });
  }
}
