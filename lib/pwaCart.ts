// Transport limits for the guest preview, not inventory or checkout rules.
export const maxQuantity = 99,
  maxLines = 100;
export type Line = { id: string; quantity: number };
export type Stored = Line & { seen?: number };
export type Item = Line & { name?: string; price?: number };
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
  products: readonly { id: string; price: number; name: string }[],
): Quote {
  const available = new Map(products.map((p) => [p.id, p]));
  const items = lines.map(({ id, quantity }) => {
    const p = available.get(id);
    return p
      ? { id, quantity, name: p.name, price: p.price }
      : { id, quantity };
  });
  return {
    items,
    ...totals(items.filter((i): i is Required<Item> => i.price !== undefined)),
  };
}
