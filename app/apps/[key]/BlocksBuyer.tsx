"use client";
import { useEffect, useState, type ReactNode } from "react";
import Storefront from "@/app/design-system/blocks-studio/Storefront";
import type { Catalog, StudioPlan } from "@/app/design-system/blocks-studio/model";
import { Commerce, useCart } from "@/components/pwa/Cart";
import type { View } from "@/components/pwa/Renderer";

export function BlocksBuyer({ view, apiBase, account, initialProduct, initialAccount }: {
  view: View & { blocksStudio: { plan: StudioPlan; storefront: Catalog } };
  apiBase: string;
  account?: ReactNode;
  initialProduct?: string;
  initialAccount?: boolean;
}) {
  const basket = useCart(view, true, apiBase);
  const [cartOpen, setCartOpen] = useState(false);
  useEffect(() => {
    const restore = () => setCartOpen(history.state?.blocksCart === apiBase);
    restore();
    window.addEventListener("popstate", restore);
    return () => window.removeEventListener("popstate", restore);
  }, [apiBase]);

  function openCart() {
    if (!view.shop || history.state?.blocksCart === apiBase) return;
    history.replaceState({ ...history.state, blocksTop: window.scrollY }, "");
    history.pushState({ ...history.state, blocksCart: apiBase }, "");
    setCartOpen(true);
  }

  function closeCart() {
    if (history.state?.blocksCart === apiBase) history.back();
    else setCartOpen(false);
  }
  const { plan, storefront } = view.blocksStudio;
  return <>
    <Storefront connected={{
      plan, catalog: storefront, buyer: storefront,
      readOnly: true, initialProduct, initialAccount, publicHref: apiBase,
      commerce: {
        buying: view.shop,
        account,
        quantity: (id) => basket.cart.items.find((item) => item.id === id)?.quantity ?? 0,
        change: (id, delta, variant, seen) => void basket.update({ id: variant ?? id, delta, seen }),
        total: basket.cart.total,
        count: basket.cart.count,
        openCart,
        lines: basket.cart.items,
        canCheckout: Boolean(view.checkout),
        busy: basket.busy,
      },
      saveFeedback: basket.error ? <p role="alert">{basket.error}</p> : undefined,
    }} />
    {cartOpen && <Commerce initialCheckout current="cart" open={(panel) => panel ? openCart() : closeCart()} model={basket} view={view} apiBase={apiBase} demo={false} />}
  </>;
}
