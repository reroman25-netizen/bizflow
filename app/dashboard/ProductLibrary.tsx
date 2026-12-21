import { MenuRow } from "@/components/business-ui";
import { Summary } from "@/components/business-ui/Services";
import { ArrowUp, ArrowDown, Package, Plus, Clock, Store } from "lucide-react";
import type { Product } from "@/lib/types";
import { formatKZT } from "@/lib/format";

export function ProductLibrary({
  products,
  query,
  search,
  edit,
  storefront,
  placement,
  error,
  preview,
}: {
  products: Product[];
  query: string;
  search: (q: string) => void;
  edit: (id?: string) => void;
  storefront?: () => void;
  placement?: {
    selected: string[];
    busy: boolean;
    save: (ids: string[]) => void;
  };
  error: boolean;
  preview: boolean;
}) {
  const matches = products.filter((p) =>
    [p.name, p.category]
      .join(" ")
      .toLocaleLowerCase("ru")
      .includes(query.trim().toLocaleLowerCase("ru")),
  );
  const shown = products.filter(
    (p) => p.is_available && (!placement || placement.selected.includes(p.id)),
  ).length;
  const order = new Map(placement?.selected.map((id, i) => [id, i]));
  if (placement)
    matches.sort(
      (a, b) => (order.get(a.id) ?? Infinity) - (order.get(b.id) ?? Infinity),
    );
  return (
    <div className="tb-stack">
      {!placement && <h1>Каталог</h1>}
      {error ? (
        <p role="alert">Не удалось загрузить каталог. Обновите страницу.</p>
      ) : (
        <>
          <Summary kind="products" title={`Всего позиций · ${products.length}`}>
            {placement ? "В приложении" : "На витрине"} · {shown}   Скрыто ·{" "}
            {products.length - shown}
          </Summary>
          {(!preview || storefront) && (
            <div className="tb-card tb-menu">
              {!preview && (
                <MenuRow
                  icon={<Plus />}
                  title="Добавить позицию"
                  description="Товар или услуга"
                  onClick={() => edit()}
                />
              )}
              {storefront && (
                <MenuRow
                  icon={<Store />}
                  title="Прежняя витрина и категории"
                  onClick={storefront}
                />
              )}
            </div>
          )}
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
                !p.is_available && (placement ? "Включите доступность в карточке" : "Скрыто"),
              ]
                .filter(Boolean)
                .join(" · ");
              const index = order.get(p.id) ?? -1;
              function move(delta: number) {
                if (!placement) return;
                const ids = placement.selected.slice();
                ids.splice(index + delta, 0, ...ids.splice(index, 1));
                placement.save(ids);
              }
              return (
                <div key={p.id}>
                  {preview ? (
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
                  )}
                  {placement && (
                    <div className="ta-placement">
                      <button
                        type="button"
                        disabled={
                          placement.busy || (!p.is_available && index < 0)
                        }
                        aria-pressed={index >= 0}
                        onClick={() =>
                          placement.save(
                            index >= 0
                              ? placement.selected.filter((id) => id !== p.id)
                              : [...placement.selected, p.id],
                          )
                        }
                      >
                        {index >= 0
                          ? "Скрыть"
                          : p.is_available
                            ? "Показать"
                            : "Недоступно"}
                      </button>
                      {index >= 0 && (
                        <>
                          <span>№ {index + 1}</span>
                          <button
                            aria-label={"Выше · " + p.name}
                            disabled={placement.busy || index === 0}
                            onClick={() => move(-1)}
                          >
                            <ArrowUp size={18} />
                          </button>
                          <button
                            aria-label={"Ниже · " + p.name}
                            disabled={
                              placement.busy ||
                              index === placement.selected.length - 1
                            }
                            onClick={() => move(1)}
                          >
                            <ArrowDown size={18} />
                          </button>
                        </>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}
