"use client";

import { useEffect, useMemo, useState } from "react";
import { getSupabaseClient } from "@/lib/supabaseClient";
import { confirmed, day, periodStart, summarize, type Entry } from "./finance";

type Turnover = Pick<ReturnType<typeof summarize>, "total" | "previous" | "change">;
type Result = { value?: Turnover; error?: boolean };
const pageSize = 200;

export function useMonthlyTurnover(business: string | undefined, active: boolean, entries: Entry[], preview: boolean, days = 30): Result {
  const [result, setResult] = useState<Result & { business?: string; days?: number }>({});
  // Refresh when the existing order synchronization encounters a changed payment.
  const recentEntries = useMemo(() => JSON.stringify(entries.filter((entry) => entry.time >= periodStart(days * 2, Date.now()))), [entries, days]);
  useEffect(() => {
    if (!business || !active || preview) return;
    let request: AbortController | undefined;
    async function refresh() {
      request?.abort();
      const controller = new AbortController();
      request = controller;
      try {
        const client = getSupabaseClient();
        const now = Date.now();
        const start = new Date(periodStart(days, now) - days * day).toISOString();
        const rows: Parameters<typeof confirmed>[0] = [];
        let cursor: string | undefined;
        for (;;) {
          let query = client.from("orders")
            .select("id,business_id,order_code,created_at,total_price,payment_status,payment_provider,payment_method,source")
            .eq("business_id", business!)
            .eq("payment_status", "paid")
            .gte("created_at", start)
            .lte("created_at", new Date(now).toISOString())
            .order("id").limit(pageSize);
          if (cursor) query = query.gt("id", cursor);
          const { data, error } = await query.abortSignal(controller.signal);
          if (error || !data) throw error ?? Error();
          if (!data.length) break;
          rows.push(...data);
          cursor = data.at(-1)!.id;
        }
        if (!controller.signal.aborted) setResult({ business, days, value: summarize(confirmed(rows, business!), days, now) });
      } catch {
        if (!controller.signal.aborted) setResult({ business, days, error: true });
      }
    }
    void refresh();
    window.addEventListener("focus", refresh);
    const timer = setInterval(refresh, 60_000);
    return () => {
      request?.abort();
      clearInterval(timer);
      window.removeEventListener("focus", refresh);
    };
  }, [business, active, preview, days, recentEntries]);
  if (preview) return { value: summarize(entries, days, Date.now()) };
  return result.business === business && result.days === days ? result : {};
}
