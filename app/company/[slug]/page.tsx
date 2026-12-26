import Link from "next/link";
import Storefront from "@/app/[slug]/page";

export default function CompanyPage() {
  return (
    <>
      <div className="px-3 pt-[var(--ui-top)]">
        <Link className="ui-btn inline-flex min-h-11 items-center px-3 text-sm" href="/">
          ← В TIYIN
        </Link>
      </div>
      <Storefront />
    </>
  );
}
