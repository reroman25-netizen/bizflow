"use client";

import { useMemo, useState } from "react";
import { Plus } from "lucide-react";
import { BlockView, Sheet, type Actions } from "./blocks";
import {
  createBlock,
  blockEntries,
  labels,
  type Block,
  type Catalog,
  type Kind,
  type StoreSettings,
} from "./model";

const presets: {
  name: string;
  description: string;
  kind: Kind;
  group: string;
  override?: Partial<Block>;
}[] = [
  {
    name: "Баннеры",
    description: "Карусель 21:9",
    kind: "banner",
    group: "Медиа",
  },
  {
    name: "Лента товаров",
    description: "Горизонтальная прокрутка",
    kind: "product",
    group: "Продажи",
  },
  {
    name: "Сетка товаров",
    description: "Два товара в ряд",
    kind: "product",
    group: "Продажи",
    override: { layout: "grid" },
  },
  {
    name: "Категории",
    description: "Визуальная навигация",
    kind: "category",
    group: "Продажи",
  },
  {
    name: "Услуги",
    description: "Запись и бронирование",
    kind: "service",
    group: "Продажи",
  },
  {
    name: "Вертикальные видео",
    description: "Медиа с товарами",
    kind: "media",
    group: "Медиа",
  },
  {
    name: "Фотогалерея",
    description: "Портфолио и фотографии",
    kind: "media",
    group: "Медиа",
    override: {
      mode: "photo",
      ratio: "1:1",
      layout: "grid",
      title: "Наши работы",
    },
  },
  {
    name: "Социальные сети",
    description: "Ссылки и контакты",
    kind: "social",
    group: "Информация",
  },
  {
    name: "Информация",
    description: "О компании",
    kind: "info",
    group: "Информация",
  },
];

export const inertActions: Actions = {
  openProduct() {},
  openService() {},
  add() {},
  toggleFavorite() {},
  favorites: [],
  quantity: () => 0,
  change() {},
  category() {},
  all() {},
  media() {},
  notice() {},
  preview: true,
};

export function Library({
  catalog,
  settings,
  close,
  add,
  previewCatalog,
}: {
  catalog: Catalog;
  settings: StoreSettings;
  close: () => void;
  add: (block: Block) => void;
  previewCatalog?: (kind: Kind) => Catalog;
}) {
  const [search, setSearch] = useState("");
  const [group, setGroup] = useState("Все");
  const previews = useMemo(
    () =>
      presets.map((preset, i) => {
        const mode = preset.override?.mode ?? "video";
        const source =
          blockEntries(catalog, preset.kind, mode).length ||
          preset.kind === "info"
            ? catalog
            : (previewCatalog?.(preset.kind) ?? catalog);
        const block = createBlock(
          preset.kind,
          blockEntries(source, preset.kind, mode)
            .slice(0, 3)
            .map((x) => x.id),
          { ...preset.override, id: "preview-" + i },
        );
        return {
          ...preset,
          block,
          source,
          ids: blockEntries(catalog, preset.kind, mode).map((x) => x.id),
        };
      }),
    [catalog, previewCatalog],
  );
  const results = previews.filter(
    (p) =>
      (group === "Все" || p.group === group) &&
      (p.name + " " + p.description)
        .toLowerCase()
        .includes(search.trim().toLowerCase()),
  );
  return (
    <Sheet title="Добавить блок" close={close} full>
      <div className="panel">
        <h2>Добавить блок</h2>
        <input
          aria-label="Найти блок"
          placeholder="Найти блок"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <div className="pills" aria-label="Категория блоков">
          {["Все", "Продажи", "Медиа", "Информация"].map((x) => (
            <button
              key={x}
              className={group === x ? "selected" : ""}
              aria-pressed={group === x}
              onClick={() => setGroup(x)}
            >
              {x}
            </button>
          ))}
        </div>
        {!results.length && <p role="status">Блоки не найдены</p>}
        {results.map((p) => (
          <div className="library-card" key={p.name}>
            <div className="preview" inert>
              <BlockView
                b={p.block}
                c={p.source}
                a={inertActions}
                settings={settings}
              />
            </div>
            <div className="between">
              <div>
                <strong>{p.name}</strong>
                <small className="muted">{p.description}</small>
              </div>
              <button
                className="round dark"
                aria-label={"Добавить " + p.name}
                onClick={() => add(createBlock(p.kind, p.ids, p.override))}
              >
                <Plus />
              </button>
            </div>
          </div>
        ))}
      </div>
    </Sheet>
  );
}

type Option = string | number | readonly [string | number, string];
function SelectSetting({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string | number;
  options: readonly Option[];
  onChange: (value: string) => void;
}) {
  return (
    <label>
      {label}
      <select value={value} onChange={(e) => onChange(e.target.value)}>
        {options.map((option) => {
          const [key, caption] =
            typeof option === "string" || typeof option === "number"
              ? [option, option]
              : option;
          return (
            <option key={key} value={key}>
              {caption}
            </option>
          );
        })}
      </select>
    </label>
  );
}

const toggles = {
  showAll: "Кнопка Все",
  description: "Описание",
  favorite: "Избранное",
  duration: "Продолжительность",
  labels: "Подписи",
  play: "Значок воспроизведения",
  linked: "Привязанные предложения",
  cover: "Фото",
  logo: "Логотип",
  address: "Адрес",
  hours: "Режим работы",
  contacts: "Контакты",
  visible: "Видимость",
  autoplay: "Автопрокрутка",
  indicator: "Точки карусели",
  brandColors: "Фирменные цвета",
  discount: "Скидка",
  detailsStore: "Магазин в деталях",
  detailsDiscount: "Скидка в деталях",
  detailsDescription: "Описание в деталях",
} as const;

export function Editor({
  block,
  catalog,
  close,
  save,
}: {
  block: Block;
  catalog: Catalog;
  close: () => void;
  save: (block: Block) => void;
}) {
  const [value, setValue] = useState(block);
  const patch = (next: Partial<Block>) =>
    setValue((old) => ({ ...old, ...next }));
  const setOption = <K extends keyof Block>(
    key: K,
    label: string,
    options: readonly Option[],
  ) =>
    value[key] === undefined ? null : (
      <SelectSetting
        label={label}
        options={options}
        value={value[key] as string | number}
        onChange={(raw) =>
          patch({
            [key]: typeof value[key] === "number" ? Number(raw) : raw,
          } as Partial<Block>)
        }
      />
    );
  const card = block.kind === "product" || block.kind === "service";
  const entries = blockEntries(catalog, value.kind, value.mode);
  return (
    <Sheet title={labels[block.kind]} close={close}>
      <div className="panel">
        <h2>{labels[block.kind]}</h2>
        <label>
          Название
          <input
            value={value.title}
            maxLength={90}
            onChange={(e) => patch({ title: e.target.value })}
            placeholder="Без заголовка"
          />
        </label>
        {["product", "service", "media", "category", "social"].includes(
          block.kind,
        ) &&
          setOption("layout", "Расположение", [
            ["rail", "Лента"],
            ["grid", "Сетка"],
            ["list", "Список"],
          ])}
        {(card || block.kind === "media") &&
          setOption("size", "Размер", ["S", "M", "L"])}
        {(card || block.kind === "media" || block.kind === "banner") &&
          setOption("ratio", "Пропорции", [
            "21:9",
            "16:9",
            "4:3",
            "1:1",
            "4:5",
            "9:16",
          ])}
        {setOption("radius", "Скругление", [6, 12, 20])}
        {setOption("gap", "Расстояние", [4, 8, 12])}
        {setOption("headingSize", "Размер заголовка", [14, 16, 18, 20])}
        {setOption("surface", "Фон блока", [
          ["none", "Без фона"],
          ["white", "Белый"],
          ["soft", "Мягкий"],
        ])}
        {setOption("cardSurface", "Фон карточки", [
          ["white", "Белый"],
          ["soft", "Мягкий"],
          ["none", "Без фона"],
        ])}
        {setOption("actionStyle", "Кнопка покупки", [
          ["plus", "Плюс"],
          ["text", "С текстом"],
        ])}
        {card && (
          <label>
            Цвет действия
            <input
              type="color"
              value={value.accent ?? "#DB4545"}
              onChange={(e) => patch({ accent: e.target.value })}
            />
          </label>
        )}
        {setOption("bannerMode", "Размер баннера", [
          ["full", "Во всю ширину"],
          ["peek", "Видно следующий"],
          ["single", "Один слайд"],
        ])}
        {setOption("interval", "Интервал, сек", [3, 5, 7])}
        {setOption("categorySize", "Размер категории", [48, 64, 80])}
        {setOption("categoryStyle", "Вид категорий", [
          ["icons", "Иконки"],
          ["cards", "Карточки"],
          ["text", "Только текст"],
        ])}
        {setOption("socialSize", "Размер иконки", [40, 48, 56])}
        {setOption("socialStyle", "Вид соцсетей", [
          ["soft", "Мягкий"],
          ["brand", "Заливка"],
          ["outline", "Контур"],
        ])}
        {setOption("align", "Выравнивание", [
          ["start", "Слева"],
          ["center", "По центру"],
        ])}
        {value.mode && (
          <SelectSetting
            label="Тип медиа"
            value={value.mode}
            options={[
              ["video", "Видео"],
              ["photo", "Фото"],
            ]}
            onChange={(raw) => {
              const mode = raw as NonNullable<Block["mode"]>;
              patch({
                mode,
                ids: blockEntries(catalog, block.kind, mode).map(
                  (item) => item.id,
                ),
              });
            }}
          />
        )}
        {(Object.entries(toggles) as [keyof typeof toggles, string][])
          .filter(([key]) => value[key] !== undefined)
          .map(([key, label]) => (
            <label className="check" key={key}>
              <input
                type="checkbox"
                checked={Boolean(value[key])}
                onChange={(e) => patch({ [key]: e.target.checked })}
              />
              {label}
            </label>
          ))}
        {block.kind === "info" && (
          <label className="check">
            <input type="checkbox" checked={false} disabled />
            Рейтинг · нет подтверждённых отзывов
          </label>
        )}
        {block.kind !== "info" && (
          <>
            <h3>Из каталога</h3>
            {!entries.length && (
              <p className="muted">В этой витрине нет подходящих позиций.</p>
            )}
            {entries.map((item) => (
              <label className="check" key={item.id}>
                <input
                  type="checkbox"
                  checked={value.ids.includes(item.id)}
                  onChange={(e) =>
                    patch({
                      ids: e.target.checked
                        ? [...value.ids, item.id]
                        : value.ids.filter((id) => id !== item.id),
                    })
                  }
                />
                {item.name}
              </label>
            ))}
          </>
        )}
        <button className="cta dark" onClick={() => save(value)}>
          Сохранить изменения
        </button>
      </div>
    </Sheet>
  );
}

export function StoreControls({
  settings,
  close,
  save,
}: {
  settings: StoreSettings;
  close: () => void;
  save: (settings: StoreSettings) => void;
}) {
  const [value, setValue] = useState(settings);
  function patch(next: Partial<StoreSettings>) {
    setValue((old) => ({ ...old, ...next }));
  }
  return (
    <Sheet title="Настройки витрины" close={close}>
      <div className="panel">
        <h2>Настройки витрины</h2>
        <SelectSetting
          label="Нижнее меню"
          value={value.nav}
          options={[
            ["floating", "Плавающее"],
            ["fixed", "Обычное"],
            ["none", "Без меню"],
          ]}
          onChange={(nav) => patch({ nav: nav as StoreSettings["nav"] })}
        />
        <SelectSetting
          label="Шапка"
          value={value.header}
          options={[
            ["compact", "Компактная"],
            ["center", "По центру"],
          ]}
          onChange={(header) =>
            patch({ header: header as StoreSettings["header"] })
          }
        />
        <label>
          Цвет фона
          <input
            type="color"
            value={value.background}
            onChange={(e) => patch({ background: e.target.value })}
          />
        </label>
        <label>
          Цвет покупки
          <input
            type="color"
            value={value.accent}
            onChange={(e) => patch({ accent: e.target.value })}
          />
        </label>
        <SelectSetting
          label="Поля витрины"
          value={value.padding}
          options={[4, 8, 12, 16]}
          onChange={(raw) => patch({ padding: Number(raw) })}
        />
        <SelectSetting
          label="Расстояние между блоками"
          value={value.gap}
          options={[8, 12, 16, 20]}
          onChange={(raw) => patch({ gap: Number(raw) })}
        />
        <label className="check">
          <input
            type="checkbox"
            checked={value.navLabels}
            onChange={(e) => patch({ navLabels: e.target.checked })}
          />
          Подписи в нижнем меню
        </label>
        <label className="check">
          <input
            type="checkbox"
            checked={value.search}
            onChange={(e) => patch({ search: e.target.checked })}
          />
          Поиск
        </label>
        <button className="cta dark" onClick={() => save(value)}>
          Сохранить настройки
        </button>
      </div>
    </Sheet>
  );
}
