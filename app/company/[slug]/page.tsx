import Link from "next/link";
import Storefront from "@/app/[slug]/Storefront";
import PublishedApp from "@/app/apps/[key]/Client";
import { companyApp } from "@/lib/companyStorefront.server";

export default async function CompanyPage({ params, searchParams }: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ product?: string | string[] }>;
}) {
  const appKey = await companyApp((await params).slug);
  const { product } = await searchParams;

  return (
    <>
      <div className="px-3 pt-[var(--ui-top)]">
        <Link className="inline-flex min-h-11 items-center px-3 text-sm" href="/">
          ← В TIYIN
        </Link>
      </div>
      {appKey
        ? <PublishedApp appKey={appKey} initialProduct={typeof product === "string" ? product : undefined} />
        : <Storefront />}
    </>
  );
}
