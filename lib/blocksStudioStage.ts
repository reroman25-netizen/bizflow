import "server-only";

// The stage route must be pointed at the isolated local Supabase gateway.
export function blocksStudioStage() {
  return !blocksReleaseEnabled() && process.env.TIYIN_BLOCKS_STUDIO_STAGE_3 === "1" &&
    process.env.NEXT_PUBLIC_SUPABASE_URL === "http://127.0.0.1:3233" &&
    !process.env.SUPABASE_INTERNAL_URL;
}

export function blocksWorkspaceStage() {
  return blocksStudioStage() && process.env.TIYIN_BLOCKS_STUDIO_STAGE_4 === "1";
}

export function usesBlocksWorkspace(app: string) {
  return blocksWorkspaceStage() &&
    (process.env.TIYIN_BLOCKS_STUDIO_APPS ?? "").split(",").some((id) => id.trim() === app);
}

export function usesBlocksCommerce(app: string) {
  return usesBlocksWorkspace(app) &&
    process.env.TIYIN_BLOCKS_STUDIO_STAGE_5 === "1" &&
    process.env.TIYIN_APPS_DATABASE_URL === "postgresql://tiyin_runtime@localhost:55463/blocks_stage3" &&
    /^\/tmp\/a42-blocks\w+$/.test(process.env.TIYIN_APPS_LOCAL_SOCKET ?? "");
}

export function blocksReleaseEnabled() {
  return process.env.TIYIN_BLOCKS_STUDIO_RELEASE === "1" &&
    process.env.NEXT_PUBLIC_TIYIN_APPS === "1" &&
    process.env.TIYIN_APPS_ORIGIN?.startsWith("https://") === true;
}

export function blocksFinalReleaseEnabled() {
  return blocksReleaseEnabled() && process.env.TIYIN_BLOCKS_STUDIO_FINAL === "1";
}
