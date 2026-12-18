"use client";
import { useState } from "react";
import {
  Home,
  ShoppingBag,
  Smartphone,
  Settings2,
  ChevronLeft,
  ChevronsUpDown,
  Plus,
  Eye,
  PenLine,
  Palette,
  Images,
  Layers,
  Files,
  Menu,
  Store,
  Globe,
  Info,
  WalletCards,
  Truck,
  Gift,
  Users,
  UserCheck,
  Megaphone,
  QrCode,
  ArrowUp,
  Trash2,
  Check,
} from "lucide-react";
import {
  Card,
  MenuRow,
  Metrics,
  PrimaryButton,
} from "@/components/business-ui";
import { Navigation } from "@/components/ui/Navigation";
import { Sheet } from "@/components/ui/Sheet";
import { Chart } from "./Finance";
import { confirmed, summarize } from "./finance";
import { formatKZT } from "@/lib/format";
import type { Order } from "@/lib/types";
import type { AppScope } from "@/lib/tiyinApps";
import type { AppDesign, Block } from "@/lib/appDesign.server";
import "./apps.css";

const tabs = [
  { id: "home", label: "Главная", icon: <Home /> },
  { id: "orders", label: "Заказы", icon: <ShoppingBag /> },
  { id: "design", label: "Приложение", icon: <Smartphone /> },
  { id: "manage", label: "Управление", icon: <Settings2 /> },
] as const;
type Route = "os" | "list" | (typeof tabs)[number]["id"];
const photos = ["Чашка «Дюна»", "Ваза «Тень»", "Гостиная", "Студия"];
const products: Block[] = photos
  .slice(0, 2)
  .map((text, i) => ({ kind: "product", text, media: String(i) }));
function sample(id: string, name: string, shop: boolean, published = false) {
  const draft: AppDesign = {
    version: 1,
    theme: shop ? "clay" : "forest",
    menu: shop,
    pages: [
      {
        title: "Главная",
        blocks: [
          {
            kind: "cover",
            text: shop ? "Керамика ручной работы" : "Пространства для жизни",
            media: shop ? "0" : "2",
          },
          ...(shop
            ? products
            : [{ kind: "text" as const, text: "Дизайн интерьера · Алматы" }]),
        ],
      },
    ],
  };
  return { id, name, shop, draft, live: published ? draft : null };
}
export function useAppsWorkspace(business: string, fixtures?: Order[]) {
  const [items, setItems] = useState(() => [
    sample("demo-shop", "Tamyr", true, true),
    sample("demo-studio", "Forma Studio", false, true),
  ]);
  const [id, select] = useState("demo-shop");
  const [route, go] = useState<Route>("os");
  const [query, search] = useState("");
  const [archive, setArchive] = useState(false),
    [source, setSource] = useState("all");
  const current = items.find((x) => x.id === id)!;
  const scope: AppScope = { business_id: business, app_id: id };
  // Never fall back to the business feed. Only the existing development preview provides fixtures.
  const orders =
    id === "demo-shop"
      ? (fixtures ?? []).filter(
          (o) => o.business_id === business && o.id.startsWith("demo-order-"),
        )
      : [];
  function choose(key: string) {
    select(key);
    search("");
    setArchive(false);
    setSource("all");
    go("home");
  }
  function create(name: string, shop: boolean) {
    const item = sample("demo-" + crypto.randomUUID(), name, shop);
    setItems([...items, item]);
    choose(item.id);
  }
  function update(
    patch: Partial<Pick<typeof current, "draft" | "live" | "name">>,
  ) {
    setItems(items.map((x) => (x.id === id ? { ...x, ...patch } : x)));
  }
  function back() {
    go(route === "home" ? "list" : "home");
  }
  return {
    scope,
    current,
    items,
    route,
    go,
    choose,
    update,
    create,
    orders,
    query,
    search,
    archive,
    setArchive,
    source,
    setSource,
    back,
  };
}
const tools = [
  ["Каталог", Store],
  ["Медиатека", Images],
  ["Страницы", Files],
  ["Блоки", Layers],
  ["Дизайн", Palette],
  ["Клиентское меню", Menu],
] as const;
const management = [
  ["Информация о приложении", Info, "Название и тип"],
  ["Оплата", WalletCards, "Способы оплаты и проверка чеков"],
  ["Доставка", Truck, "Курьеры и тарифы"],
  ["Бонусы", Gift, "Правила программы лояльности"],
  ["Клиенты", Users, "Клиенты этого приложения"],
  ["Регистрация", UserCheck, "Отдельный вход в приложение"],
  ["Продвижение", Megaphone, "Каналы привлечения"],
  ["Ссылки и QR", QrCode, "Адрес клиентского приложения"],
  ["Публикация", Globe, "Черновик и опубликованная версия"],
] as const;
function status(x: ReturnType<typeof sample>) {
  return !x.live
    ? "Черновик"
    : x.live === x.draft
      ? "Опубликовано"
      : "Есть изменения";
}
function Photo({ id }: { id?: string }) {
  return (
    <div
      className="ta-photo"
      style={{
        backgroundPosition:
          (Number(id) % 2 ? "right" : "left") +
          " " +
          (Number(id) > 1 ? "bottom" : "top"),
      }}
    />
  );
}
export function AppsWorkspace({
  model: m,
  back,
}: {
  model: ReturnType<typeof useAppsWorkspace>;
  back: () => void;
}) {
  const { current: x, route, go, update } = m,
    d = x.draft;
  const [panel, open] = useState(""),
    [name, input] = useState(""),
    [shop, kind] = useState(true),
    [page, select] = useState(0),
    [index, pick] = useState(0);
  const close = () => open("");
  const live = panel === "Опубликованная версия";
  const doc = live && x.live ? x.live : d;
  const at = doc.pages[page] ? page : 0;
  const active = doc.pages[at],
    blocks = active.blocks;
  const data = summarize(
    confirmed(m.orders, m.scope.business_id),
    7,
    Date.now(),
  );
  function change(patch: Partial<AppDesign>) {
    update({ draft: { ...d, ...patch } });
  }
  function changePage(patch: Partial<typeof active>) {
    change({
      pages: d.pages.map((p, i) => (i === at ? { ...p, ...patch } : p)),
    });
  }
  function patchBlock(patch: Partial<Block>) {
    changePage({
      blocks: blocks.map((b, i) => (i === index ? { ...b, ...patch } : b)),
    });
  }
  function field(
    label: string,
    value: string,
    set: (s: string) => void,
    max = 40,
  ) {
    return (
      <label>
        {label}
        <input
          className="ta-input"
          maxLength={max}
          value={value}
          onChange={(e) => set(e.target.value.replace(/[<>]/g, ""))}
        />
      </label>
    );
  }
  function tool(title: string) {
    input("");
    open(title);
  }
  const preview = (
    <div className={"ta-client " + doc.theme}>
      <div className="tb-row">
        <strong className="tb-grow">{x.name}</strong>
        {doc.pages.length > 1 && (
          <select
            aria-label="Страница"
            value={at}
            onChange={(e) => select(Number(e.target.value))}
          >
            {doc.pages.map((p, i) => (
              <option key={i} value={i}>
                {p.title}
              </option>
            ))}
          </select>
        )}
      </div>
      {blocks.map((b, i) => (
        <div key={i} className={"ta-" + b.kind}>
          {b.media !== undefined && <Photo id={b.media} />}
          <strong>{b.text}</strong>
        </div>
      ))}
      {doc.menu && (
        <div className="ta-menu">
          {doc.pages.map((p, i) => (
            <button key={i} aria-pressed={i === at} onClick={() => select(i)}>
              {p.title}
            </button>
          ))}
        </div>
      )}
    </div>
  );
  const option = management.find(([title]) => title === panel);
  const publish = (
    <MenuRow
      icon={<Globe />}
      title="Публикация"
      description={status(x)}
      onClick={() => tool("Публикация")}
    />
  );
  return (
    <section className="ta-space tb-stack">
      <div className="tb-row">
        <button className="tb-icon" aria-label="Назад" onClick={back}>
          <ChevronLeft />
        </button>
        <div className="tb-grow">
          <small>TIYIN APPS · ДЕМО</small>
          {route === "list" ? (
            <h1>Мои приложения</h1>
          ) : (
            <button className="ta-name" onClick={() => tool("Мои приложения")}>
              {x.name}
              <ChevronsUpDown size={17} />
            </button>
          )}
        </div>
        {route === "list" ? (
          <button
            className="tb-icon"
            aria-label="Создать приложение"
            onClick={() => tool("Создать приложение")}
          >
            <Plus />
          </button>
        ) : (
          <button
            className="tb-icon"
            aria-label="Клиентский предпросмотр"
            onClick={() => tool("Предпросмотр")}
          >
            <Eye />
          </button>
        )}
      </div>
      {route === "list" && (
        <>
          <p className="tb-muted">
            Демо-приложения и изменения доступны до перезагрузки страницы.
          </p>
          {m.items.map((item) => (
            <Card key={item.id}>
              <button
                aria-label={"Открыть " + item.name}
                className="ta-banner"
                onClick={() => m.choose(item.id)}
              >
                <Photo
                  id={
                    item.draft.pages[0].blocks.find((b) => b.kind === "cover")
                      ?.media ?? (item.shop ? "0" : "2")
                  }
                />
                <span>{status(item)}</span>
              </button>
              <MenuRow
                icon={item.shop ? <ShoppingBag /> : <Store />}
                title={item.name}
                description={item.shop ? "Интернет-магазин" : "Компания"}
                onClick={() => m.choose(item.id)}
              />
            </Card>
          ))}
          <PrimaryButton onClick={() => tool("Создать приложение")}>
            Создать приложение
          </PrimaryButton>
        </>
      )}
      {route === "home" && (
        <div className="finance tb-stack">
          <Card>
            <small>Оплачено за 7 дней · демо</small>
            <strong className="tb-amount">
              {data.rows.length ? formatKZT(data.total) : "Нет данных"}
            </strong>
            {data.rows.length > 0 && (
              <Chart key={x.id} bins={data.bins} days={7} />
            )}
            <Metrics
              items={[
                { label: "Заказы", value: m.orders.length },
                { label: "Оплачено", value: data.rows.length },
              ]}
            />
          </Card>
          <Card>
            <MenuRow
              icon={<ShoppingBag />}
              title="Заказы"
              count={m.orders.length}
              onClick={() => go("orders")}
            />
            <MenuRow
              icon={<PenLine />}
              title="Редактор приложения"
              onClick={() => go("design")}
            />
            {publish}
          </Card>
        </div>
      )}
      {route === "design" && (
        <>
          <div className="tb-row">
            <h2 className="tb-grow">Приложение</h2>
            <button className="ta-action" onClick={() => tool("Предпросмотр")}>
              Предпросмотр
            </button>
          </div>
          <div className="ta-tools">
            {tools.map(([title, Icon]) => (
              <button key={title} onClick={() => tool(title)}>
                <Icon size={21} />
                {title}
              </button>
            ))}
          </div>
          <PrimaryButton onClick={() => tool("Блоки")}>
            Редактировать
          </PrimaryButton>
          <Card>{publish}</Card>
          {preview}
        </>
      )}
      {route === "manage" && (
        <>
          <h2>Управление</h2>
          <Card>
            {management.map(([title, Icon, description]) => (
              <MenuRow
                key={title}
                title={title}
                icon={<Icon />}
                description={description}
                onClick={() => {
                  input(x.name);
                  open(title);
                }}
              />
            ))}
          </Card>
        </>
      )}
      {route !== "list" && (
        <Navigation
          label="Кабинет приложения"
          items={tabs}
          current={route}
          onSelect={go}
          className="tb-nav ta-dock"
        />
      )}
      {panel && (
        <Sheet title={panel} close={close}>
          <div className="ta-sheet tb-stack">
            <h2>{panel}</h2>
            <small>Демо · {route === "list" ? "TIYIN APPS" : x.name}</small>
            {panel === "Мои приложения" && (
              <>
                {m.items.map((item) => (
                  <MenuRow
                    key={item.id}
                    icon={item.id === x.id ? <Check /> : <Smartphone />}
                    title={item.name}
                    description={status(item)}
                    onClick={() => {
                      close();
                      m.choose(item.id);
                    }}
                  />
                ))}
                <PrimaryButton
                  onClick={() => {
                    go("list");
                    close();
                  }}
                >
                  Все приложения
                </PrimaryButton>
              </>
            )}
            {panel === "Создать приложение" && (
              <>
                {field("Название", name, input)}
                <div className="ui-segments">
                  {["Магазин", "Компания"].map((t, i) => (
                    <button
                      key={t}
                      aria-pressed={shop === (i === 0)}
                      onClick={() => kind(!i)}
                    >
                      {t}
                    </button>
                  ))}
                </div>
                <PrimaryButton
                  disabled={!name.trim()}
                  onClick={() => {
                    m.create(name.trim(), shop);
                    close();
                  }}
                >
                  Создать черновик
                </PrimaryButton>
              </>
            )}
            {(panel === "Предпросмотр" || live) && preview}
            {panel === "Блоки" && (
              <>
                <strong>{active.title}</strong>
                {blocks.map((b, i) => (
                  <div className="tb-row" key={i}>
                    <button
                      className="tb-grow"
                      onClick={() => {
                        pick(i);
                        input(b.text);
                        open("Изменить блок");
                      }}
                    >
                      {b.text} ✎
                    </button>
                    {i > 0 && (
                      <button
                        aria-label="Поднять"
                        onClick={() => {
                          const list = [...blocks];
                          list.splice(i - 1, 0, ...list.splice(i, 1));
                          changePage({ blocks: list });
                        }}
                      >
                        <ArrowUp />
                      </button>
                    )}
                    <button
                      aria-label="Удалить"
                      onClick={() =>
                        changePage({ blocks: blocks.filter((_, j) => j !== i) })
                      }
                    >
                      <Trash2 size={18} />
                    </button>
                  </div>
                ))}
                <PrimaryButton
                  onClick={() => {
                    pick(blocks.length);
                    tool("Изменить блок");
                  }}
                >
                  Добавить текст
                </PrimaryButton>
                <button onClick={() => open("Медиатека")}>
                  Добавить обложку
                </button>
              </>
            )}
            {panel === "Изменить блок" && (
              <>
                {field("Текст", name, input, 160)}
                <PrimaryButton
                  disabled={!name.trim()}
                  onClick={() => {
                    if (blocks[index]) patchBlock({ text: name.trim() });
                    else
                      changePage({
                        blocks: [
                          ...blocks,
                          { kind: "text", text: name.trim() },
                        ],
                      });
                    close();
                  }}
                >
                  Готово
                </PrimaryButton>
              </>
            )}
            {panel === "Страницы" && (
              <>
                {d.pages.map((p, i) => (
                  <button
                    key={i}
                    onClick={() => {
                      select(i);
                      close();
                    }}
                  >
                    {p.title}
                    {at === i ? " ✓" : ""}
                  </button>
                ))}
                {field("Новая страница", name, input)}
                <PrimaryButton
                  disabled={!name.trim() || d.pages.length >= 12}
                  onClick={() => {
                    change({
                      pages: [...d.pages, { title: name.trim(), blocks: [] }],
                    });
                    select(d.pages.length);
                    close();
                  }}
                >
                  Добавить страницу
                </PrimaryButton>
              </>
            )}
            {panel === "Медиатека" && (
              <>
                <p>Выберите обложку для страницы</p>
                <div className="ta-gallery">
                  {photos.map((t, i) => (
                    <button
                      key={t}
                      onClick={() => {
                        const cover = blocks.find((b) => b.kind === "cover");
                        changePage({
                          blocks: [
                            {
                              kind: "cover",
                              text: cover?.text || t,
                              media: String(i),
                            },
                            ...blocks.filter((b) => b.kind !== "cover"),
                          ],
                        });
                        close();
                      }}
                    >
                      <Photo id={String(i)} />
                      {t}
                    </button>
                  ))}
                </div>
              </>
            )}
            {panel === "Каталог" && (
              <>
                <p>Товары на странице «{active.title}»</p>
                {products.map((p) => {
                  const has = blocks.some(
                    (b) => b.kind === "product" && b.media === p.media,
                  );
                  return (
                    <MenuRow
                      key={p.media}
                      icon={has ? <Check /> : <Plus />}
                      title={p.text}
                      description={has ? "На странице" : "Добавить"}
                      onClick={() =>
                        changePage({
                          blocks: has
                            ? blocks.filter(
                                (b) =>
                                  b.kind !== "product" || b.media !== p.media,
                              )
                            : [...blocks, p],
                        })
                      }
                    />
                  );
                })}
              </>
            )}
            {panel === "Дизайн" &&
              (["clay", "forest", "ocean"] as const).map((theme, i) => (
                <button
                  key={theme}
                  onClick={() => {
                    change({ theme });
                    close();
                  }}
                >
                  {["Терракота", "Хвоя", "Океан"][i]}{" "}
                  {theme === d.theme ? "✓" : ""}
                </button>
              ))}
            {panel === "Клиентское меню" && (
              <MenuRow
                icon={<Menu />}
                title="Нижнее меню страниц"
                description={d.menu ? "Включено" : "Выключено"}
                onClick={() => change({ menu: !d.menu })}
              />
            )}
            {panel === "Публикация" && (
              <>
                <strong>{status(x)}</strong>
                <button onClick={() => open("Предпросмотр")}>
                  Посмотреть черновик
                </button>
                {x.live && (
                  <button onClick={() => open("Опубликованная версия")}>
                    Опубликованная версия
                  </button>
                )}
                <PrimaryButton
                  disabled={x.live === d}
                  onClick={() => {
                    update({ live: d });
                    close();
                  }}
                >
                  Опубликовать в демо
                </PrimaryButton>
              </>
            )}
            {panel === "Информация о приложении" && (
              <>
                {field("Название", name, input)}
                <PrimaryButton
                  disabled={!name.trim()}
                  onClick={() => {
                    update({ name: name.trim() });
                    close();
                  }}
                >
                  Сохранить в демо
                </PrimaryButton>
              </>
            )}
            {option &&
              panel !== "Публикация" &&
              panel !== "Информация о приложении" && (
                <>
                  <strong>{option[2]}</strong>
                  <p>
                    Подключение к сервису пока недоступно. Настройки бизнеса не
                    изменяются.
                  </p>
                </>
              )}
          </div>
        </Sheet>
      )}
    </section>
  );
}
