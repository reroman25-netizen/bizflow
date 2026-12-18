import { useState, useEffect, useCallback, useRef } from "react";
import { getSupabaseClient } from "@/lib/supabaseClient";
import { VisualStorefrontEditor } from "@/components/VisualStorefrontEditor";
import { ProductLibrary } from "./ProductLibrary";
import type { AppScope } from "@/lib/tiyinApps";
import { appCatalog } from "@/lib/tiyinApps";
import type { Business, Product } from "@/lib/types";
import { formatKZT } from "@/lib/format";

type CatalogData = { products: Product[]; selected: string[] };
export type LibraryContext = {
  business: Business;
  products: Product[];
  onProductsChange: React.Dispatch<React.SetStateAction<Product[]>>;
};
export function useAppCatalog(
  scope: AppScope,
  surface: string,
  demo: boolean,
  shared: Product[],
) {
  const [data, set] = useState<CatalogData>({ products: [], selected: [] });
  const [busy, loading] = useState(false),
    [error, warn] = useState("");
  const { app_id: id, business_id: business } = scope;
  const writing = useRef(false);
  const generation = useRef(0);
  const load = useCallback(
    async (selected?: string[]) => {
      if (!id || demo || writing.current) return;
      writing.current = !!selected;
      const seq = ++generation.current;
      loading(true);
      warn("");
      try {
        const {
          data: { session },
        } = await getSupabaseClient().auth.getSession();
        if (!session) throw Error();
        const r = await fetch(
          "/api/dashboard/apps" +
            (selected ? "" : "?action=catalog&id=" + encodeURIComponent(id)),
          {
            method: selected ? "POST" : "GET",
            cache: "no-store",
            headers: {
              Authorization: "Bearer " + session.access_token,
              "X-Tiyin-Business": business,
              "Content-Type": "application/json",
            },
            body: selected
              ? JSON.stringify({
                  action: "arrange",
                  id,
                  expected: data.selected,
                  selected,
                })
              : undefined,
          },
        );
        const result = await r.json();
        if (seq !== generation.current) return;
        if (r.status === 409) {
          warn("Список изменился. Обновите каталог и повторите действие.");
          return;
        }
        if (
          !r.ok ||
          result.id !== id ||
          result.business !== business ||
          !result.products.every((p: Product) => p.business_id === business)
        )
          throw Error();
        set(result);
      } catch {
        if (seq === generation.current)
          warn("Не удалось загрузить или сохранить каталог.");
      } finally {
        if (selected) writing.current = false;
        if (seq === generation.current) loading(false);
      }
    },
    [business, id, demo, data.selected],
  );
  const refresh = useRef(load);
  refresh.current = load;
  useEffect(() => {
    if (!surface || !id || demo) return;
    const reload = () => void refresh.current();
    reload();
    window.addEventListener("focus", reload);
    return () => {
      window.removeEventListener("focus", reload);
    };
  }, [surface, id, business, demo]);
  useEffect(
    () => () => {
      generation.current++;
    },
    [id, business],
  );
  const products = demo
    ? shared.filter((p) => p.business_id === business)
    : data.products;
  const visible = appCatalog(
    scope,
    products,
    data.selected.map((product_id, position) => ({
      ...scope,
      product_id,
      position,
      published: true,
    })),
  );
  return {
    products,
    visible,
    selected: data.selected,
    busy,
    error,
    load,
    save: (ids: string[]) =>
      demo ? set({ products: [], selected: ids }) : void load(ids),
  };
}
type Model = ReturnType<typeof useAppCatalog>;
export function CatalogPreview({ catalog: c }: { catalog: Model }) {
  if (c.error) return <p role="alert">{c.error}</p>;
  if (!c.visible.length) return null;
  return (
    <section className="ta-assortment">
      <h3>Каталог</h3>
      {c.visible.map((p) => (
        <div className="tb-row" key={p.id}>
          <div className="tb-grow">
            <strong>{p.name}</strong>
            <div>{p.item_type === "service" ? "Услуга" : p.category}</div>
          </div>
          <strong>{formatKZT(p.price)}</strong>
        </div>
      ))}
    </section>
  );
}
export function AppCatalog({
  catalog: c,
  demo,
  edit,
}: {
  catalog: Model;
  demo: boolean;
  edit: (id?: string) => void;
}) {
  const [query, search] = useState("");
  return (
    <>
      <p className="tb-muted">
        Товары и услуги общие для бизнеса. Показ и порядок меняются только в
        этом приложении.
      </p>
      {c.busy && <p role="status">Обновление…</p>}
      {c.error ? (
        <>
          <p role="alert">{c.error}</p>
          <button onClick={() => c.load()}>Обновить каталог</button>
        </>
      ) : (
        <ProductLibrary
          query={query}
          search={search}
          products={c.products}
          preview={demo}
          edit={edit}
          error={false}
          placement={c}
        />
      )}
    </>
  );
}
export function CatalogForm({
  catalog: c,
  library,
  initial,
  close,
}: {
  catalog: Model;
  library: LibraryContext;
  initial: string;
  close: (notice?: string) => void;
}) {
  const [pending, consume] = useState(true);
  const [error, warn] = useState("");
  return (
    <div className="tb-native-editor">
      <VisualStorefrontEditor
        business={library.business}
        products={c.products}
        onProductsChange={library.onProductsChange}
        initialEditId={pending && initial ? initial : undefined}
        initialOpenAddProduct={pending && !initial}
        onConsumedInitialAdd={() => consume(false)}
        onNotice={(message) => {
          close(message);
          void c.load();
        }}
        onError={warn}
        productSheet={{ close: () => close(), error }}
      />
    </div>
  );
}
