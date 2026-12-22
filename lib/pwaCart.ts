import type { VariantConfig } from "./catalogVariants";
// Transport limits for the guest preview, not inventory or checkout rules.
export const maxQuantity = 99,
  maxLines = 100;
export type Line = { id: string; quantity: number };
export type Stored = Line & { seen?: number };
export type Item = Line & {
  name?: string;
  price?: number;
  productId?: string;
  variantId?: string;
  values?: string[];
  stock?: number;
};
export type Quote = { items: Item[]; total: number; count: number };
export function parseLines(input: unknown, local = false): Stored[] | null {
  if (!Array.isArray(input) || input.length > maxLines) return null;
  const ids = new Set<string>(),
    result: Stored[] = [];
  for (const p of input) {
    if (
      !p ||
      typeof p !== "object" ||
      Array.isArray(p) ||
      Object.keys(p).some(
        (k) => k !== "id" && k !== "quantity" && !(local && k === "seen"),
      ) ||
      typeof p.id !== "string" ||
      !/^([a-f0-9]{8}-)([a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(p.id) ||
      ids.has(p.id) ||
      !Number.isSafeInteger(p.quantity) ||
      p.quantity < 1 ||
      p.quantity > maxQuantity
    )
      return null;
    ids.add(p.id);
    result.push({
      id: p.id,
      quantity: p.quantity,
      ...(local && Number.isSafeInteger(p.seen) && p.seen >= 0
        ? { seen: p.seen }
        : {}),
    });
  }
  return result;
}
export function totals(items: readonly { price: number; quantity: number }[]) {
  return {
    count: items.reduce((sum, i) => sum + i.quantity, 0),
    total: items.reduce((sum, i) => sum + i.price * i.quantity, 0),
  };
}
export function quote(
  lines: Line[],
  products: readonly {
    id: string;
    price: number;
    name: string;
    catalog_variants?: VariantConfig | null;
  }[],
): Quote {
  const available = new Map<string, Omit<Item, "quantity">>();
  const baseIds = new Set(products.map((p) => p.id));
  const ambiguous = new Set<string>();
  function add(item: Omit<Item, "quantity">) {
    if (available.has(item.id)) ambiguous.add(item.id);
    available.set(item.id, item);
  }
  for (const p of products) {
    const config = p.catalog_variants;
    if (!config?.parameters.length) {
      add({ id: p.id, name: p.name, price: p.price });
      continue;
    }
    for (const variant of config.variants) {
      if (variant.available === false || variant.stock === 0) continue;
      const values = config.parameters.map(
        (p) => p.values.find((v) => variant.values.includes(v.id))?.label ?? "",
      );
      if (baseIds.has(variant.id)) continue;
      add({
        id: variant.id,
        productId: p.id,
        variantId: variant.id,
        values,
        name: p.name + " · " + values.join(" / "),
        price: variant.price ?? p.price,
        stock: variant.stock,
      });
    }
  }
  const items = lines.map(({ id, quantity }) => {
    const p = available.get(id);
    return p &&
      !ambiguous.has(id) &&
      (p.stock === undefined || quantity <= p.stock)
      ? { ...p, quantity }
      : { id, quantity };
  });
  return {
    items,
    ...totals(items.filter((i): i is Required<Item> => i.price !== undefined)),
  };
}
