import { redirect } from "next/navigation";
import Storefront from "./Storefront";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";

type Query = Record<string, string | string[] | undefined>;

async function resolveAddress(slug: string, params: Query) {
  if (process.env.NEXT_PUBLIC_TIYIN_APPS !== "1" || !/^[a-z0-9-]{2,40}$/.test(slug)) return null;
  const ref = typeof params.ref === "string" ? params.ref : typeof params.src === "string" ? params.src : "";
  try {
    const { data, error } = await getSupabaseAdmin().rpc("tiyin_resolve_storefront_address", {
      p_slug: slug, p_ref: ref.trim().toLowerCase().slice(0, 48), p_new_qr: params.via === "app",
    });
    return !error && typeof data === "string" && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(data) ? data : null;
  } catch {
    return null;
  }
}

export default async function Page({ params, searchParams }: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<Query>;
}) {
  const [{ slug }, query] = await Promise.all([params, searchParams]);
  const app = await resolveAddress(slug, query);
  if (app) {
    const forwarded = new URLSearchParams();
    for (const [key, value] of Object.entries(query)) {
      if (key === "via" && value === "app") continue;
      for (const item of Array.isArray(value) ? value : value === undefined ? [] : [value])
        forwarded.append(key, item);
    }
    redirect("/apps/" + app + (forwarded.size ? "?" + forwarded : ""));
  }
  return <Storefront />;
}
