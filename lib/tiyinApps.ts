import type { Order, Product } from "./types";

export type AppScope = Readonly<{ business_id: string; app_id: string }>;
type Settings = Record<string, unknown>;
export type BusinessApp = {
  id: string;
  business_id: string;
  name: string;
  legacy: boolean;
  settings: Settings;
  created_at: string;
};
export type Placement = AppScope & {
  product_id: string;
  published: boolean;
  position: number;
};
export type Registration = AppScope & {
  client_id: string;
  actor: string;
  registered_at: string;
};
export type ServiceSetting = AppScope & {
  service: "payments" | "delivery" | "bonuses" | "clients" | "promotion";
  enabled: boolean;
  settings: Settings;
};
export type Design = AppScope & {
  revision: number;
  state: "draft" | "published";
  document: Settings;
  created_at: string;
};
export type OrderOrigin = { business_id: string; order_id: string } & (
  | {
      app_id: string | null;
      channel: "web" | "pwa" | "telegram" | "whatsapp" | "instagram";
    }
  | { app_id: null; channel: "tiyin_app" | "manual" }
);

function matches(
  scope: AppScope,
  row: { business_id: string; app_id: string | null },
) {
  return (
    !!scope.business_id &&
    !!scope.app_id &&
    row.business_id === scope.business_id &&
    row.app_id === scope.app_id
  );
}

// Projection of already authorized rows. Apply the same join before server pagination.
export function appOrders<T extends Pick<Order, "id" | "business_id">>(
  scope: AppScope,
  rows: readonly T[],
  origins: readonly OrderOrigin[],
): T[] {
  const ids = new Set(
    origins.filter((o) => matches(scope, o)).map((o) => o.order_id),
  );
  return rows.filter(
    (o) => o.business_id === scope.business_id && ids.has(o.id),
  );
}

export function appCatalog<
  T extends Pick<Product, "id" | "business_id" | "is_available">,
>(
  scope: AppScope,
  products: readonly T[],
  placements: readonly Placement[],
): T[] {
  const byId = new Map(
    products
      .filter((p) => p.business_id === scope.business_id && p.is_available)
      .map((p) => [p.id, p]),
  );
  return placements
    .filter((p) => matches(scope, p) && p.published)
    .sort(
      (a, b) =>
        a.position - b.position || a.product_id.localeCompare(b.product_id),
    )
    .flatMap((p) => byId.get(p.product_id) ?? []);
}

export function latestDesign(
  scope: AppScope,
  designs: readonly Design[],
  preview = false,
) {
  return designs.reduce<Design | undefined>(
    (latest, d) =>
      matches(scope, d) &&
      (preview || d.state === "published") &&
      (!latest || d.revision > latest.revision)
        ? d
        : latest,
    undefined,
  );
}
