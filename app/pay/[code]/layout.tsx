import type { Metadata } from "next";
import { createClient } from "@supabase/supabase-js";

export const dynamic = "force-dynamic";

function formatSum(val: number): string {
  return new Intl.NumberFormat("ru-RU").format(Math.round(val)) + " ₸";
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ code: string }> | { code: string };
}): Promise<Metadata> {
  const resolved = await Promise.resolve(params);
  const code = decodeURIComponent(resolved.code || "").trim().toUpperCase();

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseKey =
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  let title = `Счёт на оплату ${code} · TIYIN OS`;
  let description = "Безопасная онлайн-оплата счёта";
  let logoUrl = "";

  if (supabaseUrl && supabaseKey && code) {
    const supabase = createClient(supabaseUrl, supabaseKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const { data: inv } = await supabase
      .from("business_invoices")
      .select("code, title, amount, business_id")
      .eq("code", code)
      .maybeSingle();

    if (inv) {
      const { data: biz } = await supabase
        .from("businesses")
        .select("name, logo_url")
        .eq("id", inv.business_id)
        .maybeSingle();

      const bizName = (biz?.name || "TIYIN OS").trim();
      title = `Счёт на оплату · ${bizName} — ${formatSum(Number(inv.amount || 0))}`;
      description = `${inv.title} (${inv.code})`;
      logoUrl = (biz?.logo_url || "").trim();
    }
  }

  return {
    title,
    description,
    openGraph: {
      title,
      description,
      images: logoUrl ? [{ url: logoUrl }] : undefined,
    },
  };
}

export default function PayInvoiceLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return <>{children}</>;
}
