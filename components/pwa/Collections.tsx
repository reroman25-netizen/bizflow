import { useRef, type ReactNode, type CSSProperties } from "react";
import {
  GripVertical,
  Plus,
  SlidersHorizontal,
  Pencil,
  Package,
} from "lucide-react";
import type { Block } from "../../lib/appDesign.server";
import type { Product } from "./Renderer";
import { Price } from "./Cart";
export type Editor = {
  menu?: () => void;
  extra?: ReactNode;
  settings: (index: number) => void;
  add: (index: number) => void;
  item: (index: number, at: number) => void;
  save: (blocks: Block[]) => void;
};
export const names = {
  products: "Товары",
  services: "Услуги",
  slides: "Слайды",
  gallery: "Фото и видео",
  categories: "Категории",
};
export const single = {
  products: "Товар",
  services: "Услуга",
  slides: "Слайд",
  gallery: "Медиа",
  categories: "Категория",
};
export function reorder<T>(list: T[], i: number, j: number) {
  const out = list.slice();
  if (j >= 0 && j < list.length && i >= 0 && i < list.length)
    out.splice(j, 0, ...out.splice(i, 1));
  return out;
}
function Grip({
  move,
  i,
  scope,
}: {
  move: (j: number) => void;
  i: number;
  scope: string;
}) {
  const dest = useRef<HTMLElement | null>(null);
  function clear() {
    dest.current?.classList.remove("pw-target");
    dest.current = null;
  }
  return (
    <button
      type="button"
      aria-label={scope === "page" ? "Перетащить блок" : "Перетащить карточку"}
      className="pw-grip"
      onPointerDown={(e) => {
        clear();
        e.currentTarget.setPointerCapture(e.pointerId);
      }}
      onPointerMove={(e) => {
        if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
        const el = document
          .elementFromPoint(e.clientX, e.clientY)
          ?.closest<HTMLElement>('[data-sort="' + scope + '"]');
        if (
          el &&
          el.closest(".pw-body") === e.currentTarget.closest(".pw-body")
        ) {
          clear();
          dest.current = el;
          el.classList.add("pw-target");
        }
        const rail = e.currentTarget.closest(".pw-rail");
        if (rail) {
          const r = rail.getBoundingClientRect();
          rail.scrollLeft +=
            e.clientX < r.left + 25 ? -10 : e.clientX > r.right - 25 ? 10 : 0;
        } else if (e.clientY < 85 || e.clientY > window.innerHeight - 105)
          window.scrollBy(0, e.clientY < 85 ? -14 : 14);
      }}
      onLostPointerCapture={clear}
      onPointerCancel={clear}
      onPointerUp={() => {
        const j = dest.current?.dataset.pos;
        clear();
        if (j !== undefined && +j !== i) move(+j);
      }}
      onKeyDown={(e) => {
        if (
          ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(e.key)
        ) {
          e.preventDefault();
          move(i + (["ArrowUp", "ArrowLeft"].includes(e.key) ? -1 : 1));
        }
      }}
    >
      <GripVertical size={19} />
    </button>
  );
}
export function Editable({
  blocks,
  index: i,
  editor,
  children,
}: {
  blocks: Block[];
  index: number;
  editor?: Editor;
  children: ReactNode;
}) {
  if (!editor) return <>{children}</>;
  const b = blocks[i],
    g = b.group;
  return (
    <div data-sort="page" data-pos={i} className="pw-unit">
      <div className="pw-edbar">
        <Grip
          scope="page"
          i={i}
          move={(j) => editor.save(reorder(blocks, i, j))}
        />
        <button
          type="button"
          className="pw-title"
          onClick={() => editor.settings(i)}
        >
          {g && !g.hideTitle ? (
            <strong>{b.text}</strong>
          ) : (
            <small>{g ? names[g.type] : "Настроить"}</small>
          )}
          <SlidersHorizontal size={16} />
        </button>
        {g && (
          <button type="button" onClick={() => editor.add(i)}>
            <Plus size={16} />
            {single[g.type]}
          </button>
        )}
      </div>
      {children}
    </div>
  );
}
export function CollectionView({
  blocks,
  index,
  editor,
  products,
  open,
  photo,
  picture,
  filter,
  choose,
}: {
  blocks: Block[];
  index: number;
  editor?: Editor;
  products: Product[];
  open: (id: string) => void;
  photo: (p: Product) => ReactNode;
  picture: (id: string) => ReactNode;
  filter: string;
  choose: (id: string) => void;
}) {
  const block = blocks[index],
    g = block.group!,
    k = g.type;
  const category = k === "categories",
    wide = k === "slides" || k === "gallery";
  const cols = (category ? [5, 4, 3] : [3, 2, 1])[g.size];
  const width = (category ? [17, 21, 30] : wide ? [39, 72, 100] : [32, 44, 73])[
    g.size
  ];
  const children = g.items
    .map(({ id, caption, icon, ratio }, i) => {
      const p = category
        ? products.find((x) => x.category === id)
        : products.find((x) => x.id === id);
      if (
        !editor &&
        !wide &&
        (!p ||
          (!category &&
            ((p.item_type === "service") !== (k === "services") ||
              (filter && p.category !== filter))))
      )
        return null;
      return (
        <div
          key={id}
          data-sort={"items" + index}
          data-pos={i}
          className="pw-cell"
        >
          {wide ? (
            <>
              <div
                className="pw-shot"
                style={{
                  aspectRatio: [2.5, 1.75, 1, 0.8][ratio ?? g.ratio ?? 1],
                }}
              >
                {picture(id)}
              </div>
              {caption && <strong>{caption}</strong>}
            </>
          ) : (
            <button
              type="button"
              aria-label={category ? id : (p?.name ?? "Скрытая позиция")}
              aria-pressed={category ? filter === id : undefined}
              onClick={() =>
                editor
                  ? editor.item(index, i)
                  : category
                    ? choose(filter === id ? "" : id)
                    : open(id)
              }
            >
              <span className="pw-shot">
                {icon ? picture(icon) : p ? photo(p) : <Package />}
              </span>
              {category ? (
                <span>{id}</span>
              ) : p ? (
                <>
                  <Price product={p} />
                  <span>{p.name}</span>
                  {k === "services" && <b>Выбрать услугу</b>}
                </>
              ) : (
                <small>Позиция скрыта</small>
              )}
            </button>
          )}
          {editor && (
            <>
              <Grip
                scope={"items" + index}
                i={i}
                move={(j) =>
                  editor.save(
                    blocks.map((b, h) =>
                      h === index
                        ? {
                            ...b,
                            group: { ...g, items: reorder(g.items, i, j) },
                          }
                        : b,
                    ),
                  )
                }
              />
              <button
                className="pw-pen"
                aria-label="Изменить карточку"
                onClick={() => editor.item(index, i)}
              >
                <Pencil size={15} />
              </button>
            </>
          )}
        </div>
      );
    })
    .filter(Boolean);
  if (!editor && !children.length) return null;
  return (
    <div className={"pw-set " + (category ? "pw-categories" : "")}>
      {!editor && !g.hideTitle && <h2>{block.text}</h2>}
      <div
        className={"pw-cards pw-" + g.layout}
        style={{ "--cells": cols, "--width": width + "%" } as CSSProperties}
      >
        {children}
        {editor &&
          Array.from(
            {
              length: Math.max(1, (wide || category ? 4 : 2) - children.length),
            },
            (_, j) => (
              <button
                key={"empty" + j}
                type="button"
                className="pw-empty"
                style={{
                  aspectRatio: wide ? [2.5, 1.85, 1, 0.8][g.ratio ?? 1] : 1,
                }}
                onClick={() => editor.add(index)}
              >
                <Plus />
                {wide
                  ? (k === "slides" ? "Слайд " : "Медиа ") +
                    (children.length + j + 1)
                  : category
                    ? "Категория"
                    : k === "services"
                      ? "Добавить услугу"
                      : "Добавить товар"}
                {wide && g.size !== 0 && <small>Фото или видео</small>}
              </button>
            ),
          )}
      </div>
    </div>
  );
}
