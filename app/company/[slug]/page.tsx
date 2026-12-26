import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import Storefront from "@/app/[slug]/page";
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
      <div className="ui-app-toolbar ui-company-toolbar">
        <Link className="ui-app-back" href="/">
          <ArrowLeft aria-hidden /> В TIYIN
        </Link>
      </div>
      {appKey
        ? <PublishedApp appKey={appKey} initialProduct={typeof product === "string" ? product : undefined} />
        : <Storefront />}
    </>
  );
}
