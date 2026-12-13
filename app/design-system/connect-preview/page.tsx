import Link from "next/link";
import { notFound } from "next/navigation";
import ConnectWorkspace from "./ConnectWorkspace";

export default async function ConnectPreview({ searchParams }: { searchParams: Promise<{ mode?: string; tenant?: string }> }) {
  if (process.env.NODE_ENV !== "development") notFound();
  if (process.env.TIYIN_CONNECT_FIXTURE !== "1" || process.env.NEXT_PUBLIC_SUPABASE_URL !== "http://127.0.0.1:3221") {
    return <ConnectWorkspace />;
  }
  const query = await searchParams;
  const guest=query.mode === "guest";
  const mode = guest ? "buyer" : query.mode === "buyer" || query.mode === "operator" ? query.mode : "business";
  const second = query.tenant === "second" && mode === "business";
  const businessId = second ? "10000000-0000-4000-8000-000000000002" : "10000000-0000-4000-8000-000000000001";
  const accessToken = guest ? undefined : mode === "buyer" ? "fixture-buyer" : mode === "operator" ? "fixture-operator" : second ? "fixture-owner-b" : "fixture-owner";
  return <div className="tiyin-business min-h-screen p-4 md:p-8">
    <p className="tb-muted">Тестовые аккаунты и изолированная база. Изменения видны всем, кто открыл этот предпросмотр.</p>
    <nav aria-label="Тестовые роли" className="my-3 flex flex-wrap gap-3 text-sm underline">
      <Link href="/design-system/connect-preview">Бизнес Tamyr</Link>
      <Link href="/design-system/connect-preview?tenant=second">Другой бизнес</Link>
      <Link href="/design-system/connect-preview?mode=buyer">Покупатель</Link>
      <Link href="/design-system/connect-preview?mode=guest">Гость</Link>
      <Link href="/design-system/connect-preview?mode=operator">Оператор TIYIN</Link>
    </nav>
    <ConnectWorkspace key={accessToken ?? "guest"} live={{mode,businessId,slug:"fixture-tamyr",accessToken,
      product:mode === "buyer" ? {id:"30000000-0000-4000-8000-000000000001",name:"Чашка «Туман»"} : undefined}} />
  </div>;
}
