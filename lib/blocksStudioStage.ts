import "server-only";

// The stage route must be pointed at the isolated local Supabase gateway.
export function blocksStudioStage() {
  return process.env.TIYIN_BLOCKS_STUDIO_STAGE_3 === "1" &&
    process.env.NEXT_PUBLIC_SUPABASE_URL === "http://127.0.0.1:3233" &&
    !process.env.SUPABASE_INTERNAL_URL;
}
