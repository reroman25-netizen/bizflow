import { useEffect, useState } from "react";
import { getSupabaseClient } from "@/lib/supabaseClient";
import type { Order } from "@/lib/types";
import type { AppScope } from "@/lib/tiyinApps";

type Result = { key: string; orders: Order[]; failed: boolean };

// Dashboard changes invalidate this projection. Never merge it into the business feed.
export function useAppOrders(
  scope: AppScope,
  enabled: boolean,
  changes?: Order[],
) {
  const { business_id: business, app_id: id } = scope;
  const key = enabled && business && id ? business + "/" + id : "";
  const [result, set] = useState<Result>();
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!key) {
      set(undefined);
      return;
    }
    let running: AbortController | undefined;
    async function read() {
      running?.abort();
      const request = new AbortController();
      running = request;
      try {
        const {
          data: { session },
        } = await getSupabaseClient().auth.getSession();
        if (!session) throw Error();
        const response = await fetch(
          "/api/dashboard/apps?" +
            new URLSearchParams({ action: "orders", id }),
          {
            cache: "no-store",
            signal: request.signal,
            headers: {
              Authorization: "Bearer " + session.access_token,
              "X-Tiyin-Business": business,
            },
          },
        );
        if (!response.ok) throw Error();
        const data = await response.json();
        if (
          data.id !== id ||
          data.business !== business ||
          !Array.isArray(data.orders) ||
          data.orders.some((o: Order) => o.business_id !== business || !o.id) ||
          new Set(data.orders.map((o: Order) => o.id)).size !==
            data.orders.length
        )
          throw Error();
        if (!request.signal.aborted)
          set({ key, orders: data.orders, failed: false });
      } catch {
        if (!request.signal.aborted) set({ key, orders: [], failed: true });
      }
    }
    const refresh = () => {
      if (document.visibilityState === "visible" && !running?.signal.aborted)
        void read();
    };
    void read();
    const timer = window.setInterval(refresh, 30000);
    window.addEventListener("focus", refresh);
    return () => {
      running?.abort();
      window.clearInterval(timer);
      window.removeEventListener("focus", refresh);
    };
  }, [key, id, business, changes, tick]);
  const current = result?.key === key ? result : undefined;
  return {
    rows: current?.orders ?? [],
    loading: !!key && !current,
    failed: !!current?.failed,
    retry: () => {
      set(undefined);
      setTick((n) => n + 1);
    },
  };
}
