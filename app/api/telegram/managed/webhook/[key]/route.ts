import { receiveManagedShopUpdate } from "@/lib/managedTelegram.server";

export const runtime = "nodejs";

export async function POST(req: Request, { params }: { params: Promise<{ key: string }> }) {
  return receiveManagedShopUpdate(req, (await params).key);
}
