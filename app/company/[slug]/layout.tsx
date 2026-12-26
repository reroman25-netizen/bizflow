import LegacyLayout, { generateMetadata as legacyMetadata } from "@/app/[slug]/layout";
import { generateMetadata as appMetadata } from "@/app/apps/[key]/page";
import { companyApp } from "@/lib/companyStorefront.server";

type Props = { params: Promise<{ slug: string }> };
export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: Props) {
  const key = await companyApp((await params).slug);
  return key ? appMetadata({ params: Promise.resolve({ key }) }) : legacyMetadata({ params });
}

export default async function CompanyLayout({ children, params }: Props & { children: React.ReactNode }) {
  const key = await companyApp((await params).slug);
  return key ? children : <LegacyLayout params={params}>{children}</LegacyLayout>;
}
