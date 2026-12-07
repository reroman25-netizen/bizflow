import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

function gone() {
  return NextResponse.json(
    { ok: false, error: "Мессенджер отключён." },
    { status: 410, headers: { "Cache-Control": "no-store" } }
  );
}

export { gone as GET, gone as POST };
