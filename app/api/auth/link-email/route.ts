import { NextResponse } from "next/server";

// Secure Email Change requires access to the old Telegram-only address.
// Retire the legacy entry point until a supported recovery path is approved.
export async function POST() {
  return NextResponse.json(
    { error: "Подключение личной почты для Telegram пока недоступно." },
    { status: 409, headers: { "Cache-Control": "no-store" } },
  );
}
