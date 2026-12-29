import { Readable } from "node:stream";
import sharp from "sharp";
import { published, checkCart, buyerProducts, type Snapshot } from "@/lib/pwa.server";
import { appsPool } from "@/lib/appsPool.server.cjs";
import { manifest } from "@/lib/appMedia.server";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { entries } from "@/lib/auth/entry.server";
import { evaluateClientDelivery } from "@/lib/deliveryPricing";
import { normalizeKzPhoneForCashback } from "@/lib/phoneCheckout";
import { resolveOrderRecipientChatIds } from "@/lib/telegramNotify";
import { blocksFinalReleaseEnabled, blocksReleaseEnabled, blocksWorkspaceStage, usesBlocksCommerce, usesBlocksWorkspace } from "@/lib/blocksStudioStage";
import { makeCatalog } from "@/app/design-system/blocks-studio/catalog-live/catalog.server";
import { blocksSnapshot, initial as initialBlocks, projectBuyer } from "@/app/design-system/blocks-studio/catalog-live/projection.server";
import type { StorefrontSnapshot } from "@/app/design-system/blocks-studio/catalog-live/data/route";
import checkout from "@/lib/pwaCheckout.server.cjs";
export const dynamic = "force-dynamic";
type Context = { params: Promise<{ key: string; file: string }> };
const unavailable = () => new Response(null, { status: 404 });
const authActions = [
  "start",
  "finish",
  "google",
  "check",
  "rotate",
  "logout",
  "buyer",
];
async function handle(req: Request, { params }: Context) {
  const { key, file } = await params;
  const stage = blocksWorkspaceStage();
  const commerce = usesBlocksCommerce(key);
  const origin = stage && !commerce
    ? "http://127.0.0.1:3008"
    : process.env.TIYIN_APPS_ORIGIN;
  const base = "/apps/" + key;
  const post = req.method === "POST";
  if (
    !origin ||
    ((!stage || commerce) && !origin.startsWith("https://")) ||
    (commerce && new URL(origin).hostname !== "localhost") ||
    process.env.NEXT_PUBLIC_TIYIN_APPS !== "1" ||
    !/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(key) ||
    !(
      post
        ? ["checkout", "cart", ...authActions]
        : ["view", "sw.js", "manifest.webmanifest", "192.png", "512.png"]
    ).includes(file)
  )
    return unavailable();
  if (
    post &&
    (req.headers.get("origin") !== origin ||
      req.headers.get("content-type") !== "application/json" ||
      req.headers.has("authorization"))
  )
    return unavailable();
  const stageData = stage || blocksReleaseEnabled() ? await getSupabaseAdmin().rpc("tiyin_blocks_snapshot", {
    p_app: key, p_business: null,
  }) : null;
  const isolated = stageData?.data as StorefrontSnapshot | null | undefined;
  if (stage && (!isolated?.snapshot || stageData?.error)) return unavailable();
  const read = async (s: string, p: string[]) => (await appsPool().query(s, p)).rows;
  if (blocksReleaseEnabled() && stageData?.error) return unavailable();
  const released = blocksReleaseEnabled() && isolated?.released === true;
  if ((released && !isolated.document) || (blocksFinalReleaseEnabled() && !released)) return unavailable();
  const blocks = released || usesBlocksWorkspace(key);
  const [row] = stage && isolated && !commerce
    ? [{ business: isolated.business, auth_enabled: false }]
    : await read("select * from tiyin_runtime_api.binding($1)", [key]);
  if (!row || (isolated && row.business !== isolated.business)) return unavailable();
  const binding = { business: row.business, app: key, enabled: true };
  const account = row.auth_enabled && process.env.TIYIN_APPS_AUTH === "1";
  const google = !commerce && process.env.TIYIN_APPS_GOOGLE === "1";
  const enabled = account && process.env.TIYIN_APPS_CHECKOUT === "1";
  let body = "";
  if (post) {
    const decoder = new TextDecoder("utf-8", { fatal: true });
    const stream = req.body?.getReader();
    if (!stream) return unavailable();
    for (;;) {
      const { done, value } = await stream.read();
      if (done) break;
      body += decoder.decode(value, { stream: true });
      if (body.length > 18000) {
        await stream.cancel();
        return unavailable();
      }
    }
    body += decoder.decode();
  }
  if (authActions.includes(file)) {
    if (!account || req.headers.get("x-pwa-app") !== key) return unavailable();
    const auth = entries(
      origin,
      getSupabaseAdmin(),
      new Map([
        [key, { scope: "storefront", businessId: row.business, appId: key }],
      ]),
      google,
      undefined,
      {
        url:
          (process.env.SUPABASE_INTERNAL_URL ||
            process.env.NEXT_PUBLIC_SUPABASE_URL) + "/auth/v1",
        key: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
      },
    );
    return auth(
      new Request(origin + base + "/" + file, {
        method: "POST",
        headers: req.headers,
      }),
      key,
      file,
      JSON.parse(body),
    );
  }
  const files =
    stage || released || process.env.TIYIN_APPS_MEDIA === "1"
      ? await manifest(getSupabaseAdmin(), row.business)
      : [];
  const inventory = files.map((x) => ({
    ...x,
    business: row.business,
    kind: x.kind === "image" ? ("image" as const) : ("video" as const),
  }));
  const load = async (_: unknown, q = read) => {
    const snapshots: Snapshot[] = stage && isolated?.snapshot && !commerce
      ? [isolated.snapshot]
      : (await q("select tiyin_runtime_api.snapshot($1,$2) as item", [row.business, key]))
        .map((result: { item: Snapshot | null }) => result.item).filter(Boolean);
    const storage = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const view = await published(binding, async () =>
      blocks ? snapshots.map(blocksSnapshot) : snapshots, inventory, storage);
    if (!view || !isolated?.retainCatalogScope) return view;
    const legacy = await published(binding, async () => snapshots, inventory, storage);
    const allowed = new Set(legacy?.products.map(({ id }) => id));
    for (const block of isolated.document?.plan.blocks ?? []) {
      if (block.visible && (block.kind === "product" || block.kind === "service"))
        for (const id of block.ids) allowed.add(id);
    }
    const products = view.products.filter(({ id }) => allowed.has(id));
    const legacyAssets = new Set(legacy?.assets.map(({ id }) => id));
    const productAssets = new Set(products.flatMap((product) => [
      product.image_url, ...(product.gallery_urls ?? []),
      ...(product.catalog_variants?.variants.map((variant) => variant.photo) ?? []),
    ]));
    return {
      ...view, products,
      assets: view.assets.filter(({ id, url }) => legacyAssets.has(id) || productAssets.has(url)),
    };
  };
  if (file === "checkout") {
    if (!enabled) return unavailable();
    const headers = new Headers();
    const request = Object.assign(Readable.from([body]), {
      method: "POST",
      headers: Object.fromEntries(req.headers),
    });
    try {
      const result = await checkout({
        live: true,
        recipients: commerce ? () => [] : resolveOrderRecipientChatIds,
        owner: false,
        business: row.business,
        pool: appsPool(),
        origin,
        binding,
        req: request,
        res: { setHeader: (k: string, v: string) => headers.set(k, v) },
        providers: () => {
          throw Error("Unavailable");
        },
        load,
        checkCart,
        delivery: evaluateClientDelivery,
        normalize: normalizeKzPhoneForCashback,
      });
      return Response.json(result, { headers });
    } catch (e) {
      const err = e as { safe?: boolean; message: string };
      return Response.json(
        { error: err.safe ? err.message : "Проверьте состояние заказа." },
        { status: 409 },
      );
    }
  }
  if (file === "cart") {
    const cart = await checkCart(binding, JSON.parse(body), load);
    return cart
      ? Response.json({
          ...cart,
          items: cart.items.map(({ stock, ...line }) => line),
        })
      : unavailable();
  }
  const v = await load(binding);
  if (!v) return unavailable();
  if (file === "view") {
    const products = buyerProducts(v.products);
    const brand = blocks
      ? (await getSupabaseAdmin().from("businesses").select("cover_url,tagline")
        .eq("id", row.business).eq("is_active", true).maybeSingle()).data
      : undefined;
    const catalog = isolated?.snapshot && blocks
      ? makeCatalog(v.name, v.profile, products, isolated.snapshot.sections ?? [], inventory, enabled && v.shop, released, brand ?? undefined)
      : null;
    return Response.json({
      ...v,
      products,
      ...(catalog ? { blocksStudio: projectBuyer(isolated?.document?.plan ?? initialBlocks(catalog), catalog) } : {}),
      checkout: enabled && v.shop,
      account: account ? { key, endpoint: base, google } : undefined,
    });
  }
  if (file === "manifest.webmanifest")
    return Response.json(
      {
        id: base,
        start_url: base,
        scope: base,
        name: v.name,
        short_name: v.name.slice(0, 24),
        display: "standalone",
        background_color: "#ffffff",
        theme_color: v.design.accent,
        icons: [192, 512].map((n) => ({
          src: base + "/" + n + ".png",
          type: "image/png",
          sizes: n + "x" + n,
        })),
      },
      { headers: { "Content-Type": "application/manifest+json" } },
    );
  if (file === "sw.js")
    return new Response(
      `self.addEventListener("install",()=>self.skipWaiting());self.addEventListener("activate",e=>e.waitUntil(self.clients.claim()));self.addEventListener("fetch",e=>{if(e.request.mode==="navigate"&&new URL(e.request.url).pathname===${JSON.stringify(base)})e.respondWith(fetch(e.request).catch(()=>new Response("Нет соединения. Обновите страницу.",{headers:{"Content-Type":"text/plain;charset=utf-8","Cache-Control":"no-store"}})))})`,
      {
        headers: {
          "Content-Type": "text/javascript",
          "Service-Worker-Allowed": base,
        },
      },
    );
  const n = parseInt(file),
    logo = v.assets.find((a) => a.id === v.profile.logo && a.kind === "image");
  const initial = v.name.replace(/[^\p{L}\d]/gu, "").slice(0, 1) || "T";
  const color = /^#[a-f0-9]{6}$/i.test(v.design.accent ?? "")
    ? v.design.accent
    : "#0875eb";
  let input = Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512"><rect width="512" height="512" fill="${color}"/><text x="256" y="350" text-anchor="middle" font-size="270" fill="white">${initial}</text></svg>`,
  );
  if (logo) {
    const internal = process.env.SUPABASE_INTERNAL_URL;
    const prefix =
      process.env.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/$/, "") + "/";
    if (!logo.url.startsWith(prefix)) return unavailable();
    const r = await fetch(
      internal
        ? internal.replace(/\/$/, "") + "/" + logo.url.slice(prefix.length)
        : logo.url,
      {
        redirect: "error",
        signal: AbortSignal.timeout(5000),
      },
    );
    if (
      !r.ok ||
      !/^image\/(webp|png|jpeg|gif|avif)$/.test(
        r.headers.get("content-type") || "",
      ) ||
      !Number(r.headers.get("content-length")) ||
      Number(r.headers.get("content-length")) > 20971520
    )
      return unavailable();
    input = Buffer.from(await r.arrayBuffer());
  }
  return new Response(
    new Uint8Array(
      await sharp(input, { limitInputPixels: 32000000 })
        .resize(n, n)
        .png()
        .toBuffer(),
    ),
    { headers: { "Content-Type": "image/png" } },
  );
}
async function route(req: Request, c: Context) {
  try {
    const response = await handle(req, c);
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  } catch {
    return Response.json(
      { error: "Недоступно" },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    );
  }
}
export { route as GET, route as POST };
