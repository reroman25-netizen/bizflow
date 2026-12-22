export type Parameter = {
  id: string;
  name: string;
  values: { id: string; label: string }[];
};
export type Variant = {
  id: string;
  values: string[];
  price?: number;
  stock?: number;
  photo?: string;
  available?: boolean;
};
export type VariantConfig = { parameters: Parameter[]; variants: Variant[] };

const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const label = (s: unknown): s is string =>
  typeof s === "string" &&
  s.trim() === s &&
  s.length > 0 &&
  s.length <= 60 &&
  !/[<>\x00-\x1f]/u.test(s);
export const maxVariants = 100;
export const emptyVariants: VariantConfig = { parameters: [], variants: [] };

export function combinations(parameters: Parameter[]): string[][] {
  if (!parameters.length) return [];
  const count = parameters.reduce((n, p) => n * p.values.length, 1);
  if (count > maxVariants) return [];
  return parameters.reduce<string[][]>(
    (rows, p) => rows.flatMap((row) => p.values.map((v) => [...row, v.id])),
    [[]],
  );
}
export const combinationKey = (values: string[]) =>
  [...values].sort().join("/");
export function variantLabel(config: VariantConfig, variant: Variant) {
  return config.parameters.map(
    (p) => p.values.find((v) => variant.values.includes(v.id))?.label ?? "",
  );
}
function safeParameter(x: Parameter) {
  return (
    x &&
    typeof x.id === "string" &&
    uuid.test(x.id) &&
    label(x.name) &&
    Array.isArray(x.values) &&
    x.values.length >= 1 &&
    x.values.length <= 30 &&
    x.values.every(
      (v) => v && typeof v.id === "string" && uuid.test(v.id) && label(v.label),
    ) &&
    new Set(x.values.map((v) => v.label.toLowerCase())).size === x.values.length
  );
}
export function parseParameters(input: unknown): Parameter[] | null {
  if (!Array.isArray(input) || input.length > 50 || !input.every(safeParameter))
    return null;
  const allIds = input.flatMap((p) => [
    p.id,
    ...p.values.map((v: Parameter["values"][number]) => v.id),
  ]);
  if (new Set(allIds).size !== allIds.length) return null;
  return input.map((p) => ({
    id: p.id,
    name: p.name,
    values: p.values.map((v: Parameter["values"][number]) => ({
      id: v.id,
      label: v.label,
    })),
  }));
}
export function parseVariantConfig(input: unknown): VariantConfig | null {
  if (!input || typeof input !== "object") return null;
  const raw = input as VariantConfig;
  const parameters = parseParameters(raw.parameters);
  if (
    !parameters ||
    parameters.length > 5 ||
    !Array.isArray(raw.variants) ||
    new Set(parameters.map((p) => p.name.toLowerCase())).size !==
      parameters.length
  )
    return null;
  const combos = combinations(parameters);
  if (
    (parameters.length && !combos.length) ||
    combos.length !== raw.variants.length
  )
    return null;
  const keys = new Set(combos.map(combinationKey));
  const ids = new Set<string>();
  const variants: Variant[] = [];
  for (const v of raw.variants) {
    if (
      !v ||
      typeof v.id !== "string" ||
      !uuid.test(v.id) ||
      ids.has(v.id) ||
      !Array.isArray(v.values) ||
      !v.values.every((id) => typeof id === "string") ||
      !keys.delete(combinationKey(v.values)) ||
      (v.price !== undefined &&
        (!Number.isInteger(v.price) || v.price < 0 || v.price > 1e8)) ||
      (v.stock !== undefined &&
        (!Number.isInteger(v.stock) || v.stock < 0 || v.stock > 1e7)) ||
      (v.photo !== undefined &&
        (typeof v.photo !== "string" || v.photo.length > 640)) ||
      (v.available !== undefined && typeof v.available !== "boolean")
    )
      return null;
    ids.add(v.id);
    variants.push({
      id: v.id,
      values: v.values,
      ...(v.price === undefined ? {} : { price: v.price }),
      ...(v.stock === undefined ? {} : { stock: v.stock }),
      ...(v.photo ? { photo: v.photo } : {}),
      ...(v.available === undefined ? {} : { available: v.available }),
    });
  }
  return { parameters, variants };
}
export function rebuildVariants(
  parameters: Parameter[],
  previous: VariantConfig,
): VariantConfig {
  const old = new Map(
    previous.variants.map((v) => [combinationKey(v.values), v]),
  );
  return {
    parameters,
    variants: combinations(parameters).map(
      (values) =>
        old.get(combinationKey(values)) ?? { id: crypto.randomUUID(), values },
    ),
  };
}
export function copyParameter(p: Parameter): Parameter {
  return {
    id: crypto.randomUUID(),
    name: p.name,
    values: p.values.map((v) => ({ id: crypto.randomUUID(), label: v.label })),
  };
}
