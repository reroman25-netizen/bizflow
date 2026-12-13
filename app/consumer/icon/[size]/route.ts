import sharp from "sharp";
export async function GET(
  _: Request,
  { params }: { params: Promise<{ size: string }> },
) {
  const size = Number((await params).size);
  if (![180, 192, 512].includes(size))
    return new Response(null, { status: 404 });
  const icon = await sharp("public/tiyin-mark-light.png")
    .resize(Math.round(size * 0.67), Math.round(size * 0.67), {
      fit: "contain",
      background: "#ffffff",
    })
    .png()
    .toBuffer();
  const png = await sharp({
    create: { width: size, height: size, channels: 3, background: "#ffffff" },
  })
    .composite([{ input: icon }])
    .png()
    .toBuffer();
  return new Response(new Uint8Array(png), {
    headers: {
      "Content-Type": "image/png",
      "Cache-Control": "public,max-age=86400",
    },
  });
}
