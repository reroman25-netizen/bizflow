"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { CatalogV2 } from "@/app/dashboard/CatalogV2";
import { getSupabaseClient } from "@/lib/supabaseClient";
import type { Product } from "@/lib/types";
import BlocksStudio from "../Studio";
import type { CartLine, StudioPlan } from "../model";
import type { StudioData } from "./model";

type Scope = { app: string; name: string };
const path = "/design-system/blocks-studio/catalog-live";
const endpoint = path + "/data";
const login = "/auth?returnTo=" + encodeURIComponent(path);

class RequestError extends Error {
  constructor(readonly status: number) {
    super(String(status));
  }
}
async function accessToken() {
  const { data } = await getSupabaseClient().auth.getSession();
  if (!data.session) throw new RequestError(401);
  return data.session.access_token;
}

export default function LiveStudio({ app, guest }: { app?: string; guest: boolean }) {
  const [scopes, setScopes] = useState<Scope[]>();
  const [selected, select] = useState<string>();
  const [error, setError] = useState<number>();
  useEffect(() => {
    if (guest) return;
    let live = true;
    async function list() {
      const access = await accessToken();
      const response = await fetch(endpoint + "?scopes", {
        cache: "no-store", headers: { Authorization: "Bearer " + access },
      });
      if (!response.ok) throw new RequestError(response.status);
      const values: Scope[] = await response.json();
      if (live) {
        setScopes(values);
        select(values.some((item) => item.app === app) ? app : values[0]?.app);
      }
    }
    list().catch((error) => {
      if (live) setError(error instanceof RequestError ? error.status : 503);
    });
    return () => { live = false; };
  }, [app, guest]);

  const target = guest ? app : selected;
  if (error === 401) return <p>Для редактирования войдите в TIYIN. <a href={login}>Войти</a></p>;
  if (error) return <p role="alert">Не удалось открыть витрины. Обновите страницу.</p>;
  if (!target && (guest || scopes)) return <p>Нет доступных витрин.</p>;
  if (!target) return <p role="status">Загрузка витрин…</p>;
  return <Workspace key={target} app={target} scopes={scopes ?? []} select={select} guest={guest} />;
}

function Workspace({ app, scopes, select, guest }: {
  app: string;
  scopes: Scope[];
  select: (app: string) => void;
  guest: boolean;
}) {
  const [data, setData] = useState<StudioData>();
  const [products, setProducts] = useState<Product[]>([]);
  const [catalogOpen, setCatalogOpen] = useState(false);
  const [error, setError] = useState("");
  const [saveError, setSaveError] = useState<number>();
  const [saving, setSaving] = useState(false);
  const active = useRef<StudioData>(undefined);
  const revision = useRef(0);
  const pending = useRef<StudioPlan>(undefined);
  const writing = useRef(false);
  const generation = useRef(0);
  const etag = useRef("");
  const scroll = useRef(0);
  const status = useRef<number>(undefined);
  const storefront = useRef<HTMLDivElement>(null);
  const scrollAnchor = useRef<{ id: string; top: number }>(undefined);
  const url = endpoint + "?app=" + encodeURIComponent(app);

  const request = useCallback(async (method = "GET", payload?: unknown) => {
    const access = guest || method === "POST" ? "" : await accessToken();
    const response = await fetch(url, {
      method, cache: "no-store",
      headers: {
        ...(access ? { Authorization: "Bearer " + access } : {}),
        ...(payload ? { "Content-Type": "application/json" } : {}),
        ...(guest && method === "GET" && etag.current ? { "If-None-Match": etag.current } : {}),
      },
      body: payload ? JSON.stringify(payload) : undefined,
    });
    if (response.status === 304) return null;
    if (!response.ok) throw new RequestError(response.status);
    const body = await response.json();
    if (guest && method === "GET") etag.current = response.headers.get("etag") ?? "";
    return body;
  }, [guest, url]);

  const refresh = useCallback(async () => {
    if (writing.current || pending.current) return;
    const sequence = ++generation.current;
    const next: StudioData | null = await request();
    if (!next || sequence !== generation.current || writing.current || pending.current) return;
    if (guest && active.current) {
      const ids = new Set(next.plan.blocks.map((block) => block.id));
      const anchor = Array.from(storefront.current?.querySelectorAll<HTMLElement>("[data-block-id]") ?? [])
        .find((block) => ids.has(block.dataset.blockId ?? "") && block.getBoundingClientRect().bottom > 0);
      if (anchor?.dataset.blockId)
        scrollAnchor.current = { id: anchor.dataset.blockId, top: anchor.getBoundingClientRect().top };
    }
    revision.current = next.revision;
    active.current = next;
    setData(next);
    if (next.owner) setProducts(next.owner.products);
  }, [guest, request]);

  useLayoutEffect(() => {
    const anchor = scrollAnchor.current;
    scrollAnchor.current = undefined;
    if (!anchor) return;
    const element = storefront.current?.querySelector(`[data-block-id="${CSS.escape(anchor.id)}"]`);
    if (element) window.scrollBy({ top: element.getBoundingClientRect().top - anchor.top, behavior: "instant" });
  }, [data]);

  useEffect(() => {
    let mounted = true;
    refresh().catch((error) => {
      if (!mounted) return;
      setError(error instanceof RequestError && error.status === 404
        ? "Витрина недоступна."
        : "Не удалось открыть витрину. Обновите страницу.");
    });
    return () => { mounted = false; generation.current++; };
  }, [refresh]);

  useEffect(() => {
    if (!guest) return;
    const update = () => {
      if (!document.hidden) void refresh().catch(() => undefined);
    };
    const timer = window.setInterval(update, 2500);
    window.addEventListener("focus", update);
    window.addEventListener("pageshow", update);
    document.addEventListener("visibilitychange", update);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", update);
      window.removeEventListener("pageshow", update);
      document.removeEventListener("visibilitychange", update);
    };
  }, [guest, refresh]);

  useEffect(() => {
    const confirmLeave = (event: BeforeUnloadEvent) => {
      if (pending.current) event.preventDefault();
    };
    window.addEventListener("beforeunload", confirmLeave);
    return () => window.removeEventListener("beforeunload", confirmLeave);
  }, []);

  async function flush(retry = false) {
    if (writing.current || !pending.current) return;
    writing.current = true;
    setSaving(true);
    try {
      if (retry && status.current === 409) {
        // An intentional retry after conflict may replace only this storefront.
        // If another write follows this read, the compare-and-set conflicts again.
        const latest: StudioData = await request();
        revision.current = latest.revision;
      }
      status.current = undefined;
      setSaveError(undefined);
      while (pending.current) {
        const plan: StudioPlan = pending.current;
        const saved: StudioData = await request("PUT", { revision: revision.current, plan });
        revision.current = saved.revision;
        if (pending.current === plan) {
          pending.current = undefined;
          active.current = saved;
          setData(saved);
        }
      }
    } catch (error) {
      status.current = error instanceof RequestError ? error.status : 503;
      setSaveError(status.current);
    } finally {
      writing.current = false;
      setSaving(false);
    }
  }

  function save(plan: StudioPlan) {
    if (!active.current) return;
    pending.current = plan;
    active.current = { ...active.current, plan };
    setData(active.current);
    if (!status.current) void flush();
  }

  function closeCatalog() {
    void refresh().catch(() => setError("Не удалось обновить каталог."));
    setCatalogOpen(false);
    requestAnimationFrame(() => window.scrollTo(0, scroll.current));
  }

  async function confirmCart(cart: CartLine[]) {
    const lines = cart.map((line) => ({ id: line.variantId ?? line.productId, quantity: line.quantity }));
    try {
      return (await request("POST", lines)).total as number;
    } catch (error) {
      if (error instanceof RequestError && error.status === 409) return null;
      throw error;
    }
  }

  if (!data) return <p role={error ? "alert" : "status"}>{error || "Загрузка витрины…"}</p>;
  const owner = data.owner;
  return <>
    {error && <p role="alert">{error}</p>}
    {catalogOpen && owner && (
      <div className="tiyin-blocks" data-ui-theme="light">
        <aside className="blocks-toolbar">
          <button type="button" onClick={closeCatalog}>Вернуться в Studio</button>
        </aside>
        <main className="phone">
          <CatalogV2 library={{ business: owner.business, products, onProductsChange: setProducts }}
            apps={closeCatalog} preview={false}
            onChange={() => { void refresh().catch(() => undefined); }}
          />
        </main>
      </div>
    )}
    <div ref={storefront} hidden={catalogOpen}>
      <BlocksStudio connected={{
        plan: data.plan,
        catalog: owner?.catalog ?? data.storefront,
        buyer: data.storefront,
        save,
        quote: confirmCart,
        readOnly: guest,
        saveFeedback: saveError ? (
          <div className="studio-save" role="alert">
            {saveError === 409
              ? "Другой сеанс уже сохранил изменения. Ваши правки остались в редакторе."
              : "Сохранение не удалось. Ваши правки остались в редакторе."}
            <button type="button" onClick={() => {
              if (saveError === 409 && !window.confirm("Заменить текущую версию витрины вашими правками?")) return;
              void flush(true);
            }}>{saveError === 409 ? "Сохранить мою версию" : "Повторить сохранение"}</button>
          </div>
        ) : saving ? <div className="studio-save" role="status">Сохранение…</div> : null,
        tools: <>
          <select aria-label="Витрина" value={app} onChange={(event) => {
            if (pending.current && !window.confirm("Перейти к другой витрине без сохранения этих правок?")) return;
            select(event.target.value);
          }}>
            {scopes.map((item) => <option key={item.app} value={item.app}>{item.name}</option>)}
          </select>
          <button type="button" onClick={() => {
            scroll.current = window.scrollY;
            void refresh().catch(() => undefined);
            setCatalogOpen(true);
            window.scrollTo(0, 0);
          }}>Каталог 2.0</button>
          <a href={path + "?buyer=1&app=" + app}>Публичная витрина</a>
        </>,
      }} />
    </div>
  </>;
}
