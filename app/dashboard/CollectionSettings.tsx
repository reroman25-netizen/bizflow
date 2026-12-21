import { useState } from "react";
import { GalleryHorizontal, LayoutGrid, Trash2 } from "lucide-react";
import { PrimaryButton } from "@/components/business-ui";
import { names } from "@/components/pwa/Collections";
import type { Block, Collection } from "@/lib/appDesign.server";

export function collection(type: Collection["type"]): Block {
  return {
    kind: "section",
    text: names[type],
    group: {
      type,
      layout: ["gallery", "products", "services"].includes(type)
        ? "grid"
        : "rail",
      size: 1,
      hideTitle: false,
      items: [],
    },
  };
}

export function CollectionSettings({
  initial,
  save,
  remove,
}: {
  initial: Block;
  save: (b: Block) => void;
  remove?: () => void;
}) {
  const [title, setTitle] = useState(initial.text);
  const [g, set] = useState(initial.group!);
  const wide = g.type === "gallery" || g.type === "slides";
  return (
    <>
      <label className="tb-row">
        <span className="tb-grow">Показывать заголовок</span>
        <input
          type="checkbox"
          checked={!g.hideTitle}
          onChange={(e) => set({ ...g, hideTitle: !e.target.checked })}
        />
      </label>
      {!g.hideTitle && (
        <label>
          Название блока
          <input
            className="ta-input"
            maxLength={48}
            value={title}
            onChange={(e) => setTitle(e.target.value.replace(/[<>]/g, ""))}
          />
        </label>
      )}
      <strong>Расположение</strong>
      <div className="ui-segments">
        {(["rail", "grid"] as const).map((k) => (
          <button
            key={k}
            aria-pressed={g.layout === k}
            onClick={() => set({ ...g, layout: k })}
          >
            {k === "rail" ? (
              <>
                <GalleryHorizontal size={18} /> Листать
              </>
            ) : (
              <>
                <LayoutGrid size={18} /> Сетка
              </>
            )}
          </button>
        ))}
      </div>
      <strong>Размер карточек</strong>
      <div className="ui-segments">
        {["Маленькие", "Средние", "Большие"].map((v, i) => (
          <button
            key={v}
            aria-pressed={g.size === i}
            onClick={() => set({ ...g, size: i as Collection["size"] })}
          >
            {v}
          </button>
        ))}
      </div>
      <div
        className="ta-example"
        aria-hidden
        style={{
          gridTemplateColumns:
            g.layout === "grid"
              ? "repeat(" +
                ((g.type === "categories" ? 5 : 3) - g.size) +
                ",1fr)"
              : "repeat(5," +
                (g.type === "categories"
                  ? [17, 21, 30]
                  : wide
                    ? [39, 72, 100]
                    : [32, 44, 73])[g.size] +
                "%)",
        }}
      >
        {Array.from(
          {
            length:
              g.layout === "grid"
                ? ((g.type === "categories" ? 5 : 3) - g.size) * 2
                : 5,
          },
          (_, i) => (
            <i
              key={i}
              style={{
                aspectRatio: wide ? [2.5, 1.75, 1, 0.8][g.ratio ?? 1] : 1,
              }}
            />
          ),
        )}
      </div>
      {wide && (
        <label>
          Формат
          <select
            className="ta-input"
            value={g.ratio ?? 1}
            onChange={(e) =>
              set({
                ...g,
                items: g.items.map(({ ratio, ...rest }) => rest),
                ratio: +e.target.value as Collection["ratio"],
              })
            }
          >
            {["Широкий", "Обычный", "Квадрат", "Портрет"].map((v, i) => (
              <option key={v} value={i}>
                {v}
              </option>
            ))}
          </select>
        </label>
      )}
      <PrimaryButton
        disabled={!g.hideTitle && !title.trim()}
        onClick={() =>
          save({ ...initial, group: g, text: title.trim() || names[g.type] })
        }
      >
        {remove ? "Сохранить" : "Создать и наполнить"}
      </PrimaryButton>
      {remove && (
        <button className="ta-remove" onClick={remove}>
          <Trash2 size={17} /> Убрать блок с витрины
        </button>
      )}
    </>
  );
}
