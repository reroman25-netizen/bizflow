"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { CatalogV2 } from "@/app/dashboard/CatalogV2";
import { getSupabaseClient } from "@/lib/supabaseClient";
import type { Product } from "@/lib/types";
import BlocksStudio from "../Studio";
import type { CartLine, StudioPlan } from "../model";
import type { StudioData, StudioScope } from "./model";

type Scope = StudioScope & { name: string; kind: string };
const path = "/design-system/blocks-studio/catalog-live";
const endpoint = path + "/data";

export default function LiveStudio({ app, guest }: { app?: string; guest: boolean }) {
  const [scopes, setScopes] = useState<Scope[]>([]);
  const [scope, setScope] = useState<Scope>();
  const [error, setError] = useState("");
  useEffect(() => {
    let live = true;
    fetch(endpoint + "?scopes", { cache: "no-store" }).then(async (r) => {
      if (!r.ok) throw Error();
      const values: Scope[] = await r.json();
      if (live) {
        setScopes(values);
        setScope(values.find((item) => item.app === app) ?? values[0]);
      }
    }).catch(() => live && setError("Изолированный каталог недоступен."));
    return () => { live = false; };
  }, [app]);
  if (!scope) return <p role={error ? "alert" : "status"}>{error || "Загрузка каталога…"}</p>;
  return <Workspace key={scope.app} scope={scope} scopes={scopes} switchScope={setScope} guest={guest} />;
}

function Workspace({ scope, scopes, switchScope, guest }: {
  scope: Scope;
  scopes: Scope[];
  switchScope: (scope: Scope) => void;
  guest: boolean;
}) {
  const [data, setData] = useState<StudioData>();
  const [products, setProducts] = useState<Product[]>([]);
  const [token, setToken] = useState("");
  const [catalogOpen, setCatalogOpen] = useState(false);
  const [error, setError] = useState("");
  const [saveFailed, setSaveFailed] = useState(false);
  const active = useRef<StudioData>(undefined);
  const revision = useRef(0);
  const busy = useRef(0);
  const conflict = useRef(false);
  const generation = useRef(0);
  const scroll = useRef(0);
  const queue = useRef(Promise.resolve());
  const url = endpoint + "?app=" + encodeURIComponent(scope.app);
  const request = useCallback(async (access: string, method = "GET", payload?: unknown) => {
    const response = await fetch(url, {
      method, cache: "no-store",
      headers: {
        ...(access ? { Authorization: "Bearer " + access } : {}),
        ...(payload ? { "Content-Type": "application/json" } : {}),
      },
      body: payload ? JSON.stringify(payload) : undefined,
    });
    if (!response.ok) throw Error(String(response.status));
    return response.json();
  }, [url]);
  const refresh = useCallback(async (access: string, updateProducts = true) => {
    if (busy.current) return;
    const sequence = ++generation.current;
    const next: StudioData = await request(access);
    if (sequence !== generation.current || busy.current) return;
    revision.current = next.revision;
    active.current = next;
    setData(next);
    if (updateProducts && next.owner) setProducts(next.owner.products);
  }, [request]);

  useEffect(() => {
    let mounted = true;
    const initialize = async () => {
      let access = "";
      if (!guest) {
        const { data, error } = await getSupabaseClient().auth.signInWithPassword({
          email: scope.kind + "@blocks.test", password: "blocks-fixture-password",
        });
        if (error || !data.session) throw Error();
        access = data.session.access_token;
      }
      if (!mounted) return;
      setToken(access);
      await refresh(access);
    };
    initialize().catch(() => mounted && setError("Не удалось открыть тестовую витрину."));
    return () => { mounted = false; generation.current++; };
  }, [guest, refresh, scope.kind]);

  useEffect(() => {
    if (!guest && !token) return;
    const update = () => { void refresh(token, false).catch(() => undefined); };
    const timer = window.setInterval(update, 2500);
    window.addEventListener("focus", update);
    window.addEventListener("pageshow", update);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", update);
      window.removeEventListener("pageshow", update);
    };
  }, [guest, refresh, token]);

  function save(plan: StudioPlan) {
    const current = active.current;
    if (!current || !token || saveFailed) return;
    const next = { ...current, plan };
    active.current = next;
    setData(next);
    busy.current++;
    queue.current = queue.current.then(async () => {
      try {
        if (conflict.current) return;
        const saved: StudioData = await request(token, "PUT", { revision: revision.current, plan });
        revision.current = saved.revision;
        if (busy.current === 1) {
          active.current = saved;
          setData(saved);
        }
      } catch {
        conflict.current = true;
        setSaveFailed(true);
      } finally {
        busy.current--;
      }
      if (conflict.current && !busy.current)
        await refresh(token).catch(() => undefined);
    });
  }

  function closeCatalog() {
    void refresh(token).catch(() => setError("Не удалось обновить каталог."));
    setCatalogOpen(false);
    requestAnimationFrame(() => window.scrollTo(0, scroll.current));
  }

  async function confirmCart(cart: CartLine[]) {
    const lines = cart.map((line) => ({ id: line.variantId ?? line.productId, quantity: line.quantity }));
    try {
      return (await request("", "POST", lines)).total as number;
    } catch (error) {
      if (error instanceof Error && error.message === "409") return null;
      throw error;
    }
  }

  if (!data) return <p role={error ? "alert" : "status"}>{error || "Загрузка каталога…"}</p>;
  const owner = data.owner;
  return <>
    {error && <p role="alert">{error}</p>}
    {catalogOpen && owner && (
      <div className="tiyin-blocks" data-ui-theme="light">
        <aside className="blocks-toolbar">
          <button type="button" onClick={closeCatalog}>Вернуться в Studio</button>
        </aside>
        <main className="phone">
          <CatalogV2
            library={{ business: owner.business, products, onProductsChange: setProducts }}
            apps={closeCatalog}
            preview={false}
            onChange={() => { void refresh(token, false).catch(() => undefined); }}
          />
        </main>
      </div>
    )}
    <div hidden={catalogOpen}>
      <BlocksStudio connected={{
        plan: data.plan,
        catalog: owner?.catalog ?? data.storefront,
        buyer: data.storefront,
        save,
        savingFailed: saveFailed,
        quote: confirmCart,
        readOnly: guest,
        tools: <>
          <select aria-label="Тестовый бизнес" value={scope.app} onChange={(event) => {
            const next = scopes.find((item) => item.app === event.target.value);
            if (next) switchScope(next);
          }}>
            {scopes.map((item) => <option key={item.app} value={item.app}>{item.name}</option>)}
          </select>
          <button type="button" onClick={() => {
            scroll.current = window.scrollY;
            void refresh(token).catch(() => undefined);
            setCatalogOpen(true);
            window.scrollTo(0, 0);
          }}>Каталог 2.0</button>
          <a href={path + "?buyer=1&app=" + scope.app}>Публичная витрина</a>
        </>,
      }} />
    </div>
  </>;
}
