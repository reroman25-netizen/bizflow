import { MenuRow } from "@/components/business-ui";
import { Summary } from "@/components/business-ui/Services";
import { Package, Plus, Clock, Store } from "lucide-react";
import type { Product } from "@/lib/types";
import { formatKZT } from "@/lib/format";

export function ProductLibrary({
  products,
  query,
  search,
  edit,
  storefront,
  error,
  preview,
}: {
  products: Product[];
  query: string;
  search: (q: string) => void;
  edit: (id?: string) => void;
  storefront: () => void;
  error: boolean;
  preview: boolean;
}) {
  const matches = products.filter((p) =>
    [p.name, p.category]
      .join(" ")
      .toLocaleLowerCase("ru")
      .includes(query.trim().toLocaleLowerCase("ru")),
  );
  const shown = products.filter((p) => p.is_available).length;
  return (
    <div className="tb-stack">
      <h1>Каталог</h1>
      {error ? (
        <p role="alert">Не удалось загрузить каталог. Обновите страницу.</p>
      ) : (
        <>
          <Summary kind="products" title={`Всего позиций · ${products.length}`}>
            На витрине · {shown}   Скрыто · {products.length - shown}
          </Summary>
          <div className="tb-card tb-menu">
            {!preview && (
              <MenuRow
                icon={<Plus />}
                title="Добавить позицию"
                description="Товар или услуга"
                onClick={() => edit()}
              />
            )}
            <MenuRow
              icon={<Store />}
              title="Витрина и категории"
              onClick={storefront}
            />
          </div>
          {products.length > 0 && (
            <input
              type="search"
              className="ui-field w-full px-4"
              placeholder="Название или категория"
              aria-label="Поиск по каталогу"
              value={query}
              onChange={(e) => search(e.target.value)}
            />
          )}
          <div className="tb-card tb-menu">
            {matches.length === 0 && (
              <p className="py-4 tb-muted">
                {products.length
                  ? "Ничего не найдено. Измените запрос."
                  : "Здесь появятся товары и услуги."}
              </p>
            )}
            {matches.map((p) => {
              const description = [
                formatKZT(p.price),
                p.category,
                !p.is_available && "Скрыто",
              ]
                .filter(Boolean)
                .join(" · ");
              return preview ? (
                <div key={p.id} className="py-4">
                  <strong>{p.name}</strong>
                  <p className="tb-muted">{description}</p>
                </div>
              ) : (
                <MenuRow
                  key={p.id}
                  title={p.name}
                  description={description}
                  icon={p.item_type === "service" ? <Clock /> : <Package />}
                  onClick={() => edit(p.id)}
                />
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}
