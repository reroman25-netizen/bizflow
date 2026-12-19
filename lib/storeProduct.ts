export const BADGE_META: Record<string, { label: string; className: string }> =
  {
    hit: { label: "Хит", className: "bg-amber-500 text-white" },
    new: { label: "Новинка", className: "bg-indigo-600 text-white" },
    discount: { label: "Скидка", className: "bg-rose-600 text-white" },
    in_stock: {
      label: "В наличии",
      className: "bg-emerald-50 text-emerald-700",
    },
  };

export function getProductPhotos(p: {
  image_url?: string | null;
  gallery_urls?: string[] | null;
}): string[] {
  const list: string[] = [];
  if (p.image_url?.trim()) list.push(p.image_url.trim());
  if (Array.isArray(p.gallery_urls)) {
    for (const url of p.gallery_urls) {
      if (typeof url === "string" && url.trim() && !list.includes(url.trim())) {
        list.push(url.trim());
      }
    }
  }
  return list;
}

export function discount(product: {
  old_price?: number | null;
  price: number;
}) {
  const hasDiscount = Boolean(
    product.old_price && product.old_price > product.price,
  );
  const discountPct = hasDiscount
    ? Math.round(
        ((Number(product.old_price) - product.price) /
          Number(product.old_price)) *
          100,
      )
    : 0;
  return { hasDiscount, discountPct };
}
