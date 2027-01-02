import { manageShopTelegram } from "@/lib/shopTelegram.server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const GET = manageShopTelegram;
export const POST = manageShopTelegram;
