import { receiveManagedBotEvent } from "@/lib/managedTelegram.server";

export const runtime = "nodejs";
export const POST = receiveManagedBotEvent;
