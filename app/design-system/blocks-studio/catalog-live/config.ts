import 'server-only';

export const fixture = "http://127.0.0.1:3227";
export function enabled(host: string | null) {
  return process.env.TIYIN_BLOCKS_STUDIO_PREVIEW === "1" &&
    process.env.TIYIN_BLOCKS_STUDIO_CATALOG === "1" &&
    process.env.NEXT_PUBLIC_SUPABASE_URL === fixture &&
    !process.env.SUPABASE_INTERNAL_URL &&
    process.env.SUPABASE_SERVICE_ROLE_KEY === "blocks-fixture-service" &&
    /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host ?? "");
}
