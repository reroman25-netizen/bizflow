import type { Catalog, StudioPlan } from "../model";
import type { Business, Product } from "@/lib/types";

export type StudioScope = { business: string; app: string };
export type StudioData = {
  plan: StudioPlan;
  brandColor?: string;
  revision: number;
  published?: boolean;
  storefront: Catalog;
  owner?: { business: Business; products: Product[]; catalog: Catalog };
};
