"use client";
import { useState, type ReactNode } from "react";
import Storefront from "@/app/design-system/blocks-studio/Storefront";
import type { Catalog, StudioPlan } from "@/app/design-system/blocks-studio/model";
import { Commerce, useCart } from "@/components/pwa/Cart";
import type { View } from "@/components/pwa/Renderer";

export function BlocksBuyer({ view, apiBase, account, initialProduct }: {
  view: View & { blocksStudio: { plan: StudioPlan; storefront: Catalog } };
  apiBase: string;
  account?: ReactNode;
  initialProduct?: string;
}) {
  const basket = useCart(view, true, apiBase);
  const [panel, open] = useState("");
  const { plan, storefront } = view.blocksStudio;
  return <>
    <Storefront connected={{
      plan, catalog: storefront, buyer: storefront,
      readOnly: true, initialProduct,
      commerce: {
        buying: view.shop,
        account,
        quantity: (id) => basket.cart.items.find((item) => item.id === id)?.quantity ?? 0,
        change: (id, delta, variant, seen) => void basket.update({ id: variant ?? id, delta, seen }),
        total: basket.cart.total,
        count: basket.cart.count,
        openCart: () => { if (view.shop) open("cart"); },
      },
      saveFeedback: basket.error ? <p role="alert">{basket.error}</p> : undefined,
    }} />
    {panel && <Commerce current={panel} open={open} model={basket} view={view} apiBase={apiBase} demo={false} />}
  </>;
}
