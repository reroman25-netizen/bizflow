import { cache } from "react";
import { headers } from "next/headers";
import { appsPool } from "./appsPool.server.cjs";
import { getStorefrontPwa } from "./storefrontPwaServer";

const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;

// A company may own several published apps. An explicit business-to-app
// binding selects its primary storefront without guessing from publication order.
export const companyApp = cache(async (slug: string) => {
  const raw = process.env.TIYIN_COMPANY_STOREFRONTS;
  const origin = process.env.TIYIN_APPS_ORIGIN;
  if (!raw || !origin || process.env.NEXT_PUBLIC_TIYIN_APPS !== "1") return null;
  if (origin !== "https://" + (await headers()).get("host")) return null;
  let directory: unknown;
  try {
    directory = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!directory || typeof directory !== "object" || Array.isArray(directory)) return null;
  const storefront = await getStorefrontPwa(slug);
  if (!storefront || !uuid.test(storefront.id)) return null;
  const key = (directory as Record<string, unknown>)[storefront.id];
  if (typeof key !== "string" || !uuid.test(key)) return null;
  const { rows: [binding] } = await appsPool().query(
    "select * from tiyin_runtime_api.binding($1)", [key],
  );
  return binding?.business === storefront.id ? key : null;
});
