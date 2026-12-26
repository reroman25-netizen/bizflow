import sharp from "sharp";

export async function GET(_: Request, { params }: { params: Promise<{ size: string }> }) {
  const size = Number((await params).size);
  if (![180, 192, 512].includes(size)) return new Response(null, { status: 404 });
  const inner = Math.round(size * 0.56);
  const mark = await sharp("public/tiyin-mark-light.png")
    .resize(inner, inner, { fit: "contain", background: "#ffffff" }).png().toBuffer();
  const inset = Math.round((size - inner) / 2);
  const png = await sharp({ create: { width: size, height: size, channels: 3, background: "#202124" } })
    .composite([{ input: mark, top: inset, left: inset }]).png().toBuffer();
  return new Response(new Uint8Array(png), {
    headers: { "Content-Type": "image/png", "Cache-Control": "public, max-age=86400" },
  });
}
