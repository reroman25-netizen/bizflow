import { createRoot } from "react-dom/client";
import { useState, useEffect } from "react";
import { Navigation } from "../../components/ui/Navigation";
import { Sheet } from "../../components/ui/Sheet";
import { feedback } from "../../components/ui/interaction";
import { ServiceArt } from "../../components/business-ui/ServiceArt";
import { QRCodeSVG } from "qrcode.react";
import {
  Home,
  ShoppingBag,
  Smartphone,
  Settings2,
  ChevronLeft,
  ChevronRight,
  ChevronsUpDown,
  Plus,
  Sun,
  Moon,
  LayoutGrid,
  WalletCards,
  Inbox,
  Layers,
  Images,
  Package,
  Files,
  PanelBottom,
  Eye,
  ArrowUp,
  ArrowDown,
  Trash2,
  Check,
  Truck,
  Users,
  Gift,
  ChartNoAxesCombined,
  CreditCard,
  ShoppingCart,
  Phone,
  PenLine,
  History,
  Globe,
  Image,
  Video,
  Type,
  Palette,
  ArrowUpRight,
  Building2,
} from "lucide-react";
import "../../components/ui/system.css";
import "../../components/business-ui/design-tokens.css";
import "../../components/business-ui/services.css";
import "./style.css";

const money = (n) => n.toLocaleString("ru-RU") + " ₸";
const goods = [
  ["Чашка «Дюна»", 7900],
  ["Ваза «Тень»", 18500],
  ["Проект интерьера", 240000],
  ["Консультация", 25000],
];
const labels = [
  "Обложка",
  "Каталог",
  "Фотография",
  "Видео",
  "Текст",
  "Контакты",
  "Услуги",
];
const tools = {
  blocks: ["Блоки", Layers],
  products: ["Каталог", Package],
  media: ["Медиатека", Images],
  pages: ["Страницы", Files],
  menu: ["Меню", PanelBottom],
  color: ["Дизайн", Palette],
};
const controls = {
  pay: ["Оплата", CreditCard],
  ship: ["Доставка", Truck],
  bonus: ["Бонусы", Gift],
  clients: ["Клиенты", Users],
  promo: ["Продвижение", ChartNoAxesCombined],
};
const main = ["Главная", "Финансы", "Входящие", "Сервисы"],
  tabs = ["Главная", "Заказы", "Приложение", "Управление"];
const items = (names, icons) =>
  names.map((label, id) => {
    const Icon = icons[id];
    return { label, id: String(id), icon: <Icon size={21} /> };
  });
const block = (type, title = labels[type], photo = 0) => ({
  type,
  title,
  photo,
  large: false,
});
function template(shop) {
  return {
    shop,
    accent: shop ? "#805433" : "#234941",
    menu: shop,
    products: shop ? [0, 1] : [2, 3],
    pages: [
      {
        title: "Главная",
        visible: true,
        blocks: shop
          ? [block(0, "Керамика ручной работы"), block(1, "Новая коллекция")]
          : [
              block(0, "Пространства для жизни", 2),
              block(2, "Проект • Алматы", 3),
              block(3, "Эскиз студии"),
              block(6, "Услуги"),
              block(5, "+7 000 000 00 00"),
            ],
      },
      {
        title: "О нас",
        visible: true,
        blocks: [
          block(
            4,
            shop
              ? "Создаём небольшие коллекции керамики в Алматы."
              : "Проектируем дома и общественные пространства.",
          ),
          block(5, "Алматы • По записи"),
        ],
      },
    ],
    cartLabel: "Корзина",
    pay: true,
    ship: shop,
    bonus: false,
    promo: false,
  };
}
function app(name, shop, newApp = false) {
  const draft = template(shop);
  return {
    name,
    draft,
    live: newApp ? null : draft,
    old: null,
    orders: newApp
      ? []
      : (shop ? [0, 1, 0, 1, 0, 0, 1, 0] : [2, 3, 3]).map((product, i) => ({
          product,
          client: ["Алия", "Данияр", "София", "Алия"][i % 4],
          status: i === 0 ? "Новый" : i === 1 ? "В работе" : "Завершён",
          paid: i !== 0,
        })),
    cart: [],
  };
}
const sum = (orders) =>
  orders.reduce((s, o) => s + (o.paid ? goods[o.product][1] : 0), 0);
function Art() {
  return (
    <svg className="appsArt" viewBox="0 0 150 100" aria-hidden>
      <defs>
        <linearGradient id="o" x2=".6" y2="1">
          <stop stopColor="#74cdff" />
          <stop offset="1" stopColor="#0662ef" />
        </linearGradient>
      </defs>
      <g transform="rotate(13 75 50)">
        <rect x="59" y="6" width="50" height="86" rx="12" fill="#6582ba" />
        <rect
          x="56"
          y="3"
          width="50"
          height="86"
          rx="12"
          fill="#cce5ff"
          stroke="white"
          strokeWidth="3"
        />
        <rect x="71" y="8" width="19" height="4" rx="2" fill="#16375b" />
        {[0, 1, 2, 3].map((i) => (
          <rect
            key={i}
            x={61 + (i % 2) * 22}
            y={20 + Math.floor(i / 2) * 23}
            rx="6"
            width="18"
            height="18"
            fill={i === 1 ? "white" : "url(#o)"}
          />
        ))}
      </g>
      <g className="float">
        <rect
          x="24"
          y="28"
          width="43"
          height="43"
          rx="13"
          transform="rotate(-12 46 50)"
          fill="url(#o)"
          stroke="#b6e3ff"
        />
        <path
          d="M35 52l21-5M43 39l5 21"
          stroke="white"
          strokeLinecap="round"
          strokeWidth="5"
        />
      </g>
    </svg>
  );
}
function Photo({ n }) {
  return (
    <div
      role="img"
      aria-label={goods[n][0]}
      className="photo"
      style={{
        backgroundPosition:
          (n % 2 ? "100%" : "0%") + " " + (n > 1 ? "100%" : "0%"),
      }}
    />
  );
}
function Button({ children, onClick, selected }) {
  return (
    <button className={selected ? "primary" : "soft"} onClick={onClick}>
      {children}
    </button>
  );
}
function Row({ icon: Icon, title, sub, onClick, end }) {
  return (
    <button className="row" onClick={onClick}>
      {Icon && (
        <i>
          <Icon size={19} />
        </i>
      )}
      <span>
        {title}
        {sub && <small>{sub}</small>}
      </span>
      {end ?? <ChevronRight size={17} />}
    </button>
  );
}
function Demo() {
  const [apps, set] = useState(() => [
    app("Tamyr", true),
    app("Forma Studio", false),
  ]);
  const [id, select] = useState(0),
    [screen, screenTo] = useState("list"),
    [dialog, open] = useState(""),
    [page, pg] = useState(0),
    [edit, editing] = useState(false),
    [view, preview] = useState(""),
    [idx, index] = useState(0),
    [dark, theme] = useState(matchMedia("(prefers-color-scheme:dark)").matches),
    [name, input] = useState(""),
    [kind, choose] = useState(true),
    [filter, filterBy] = useState("Все"),
    [note, toast] = useState("");
  const a = apps[id],
    d = a.draft,
    config = view === "live" ? a.live : d,
    active = config.pages[page] || config.pages[0],
    blocks = active.blocks,
    dirty = JSON.stringify(d) !== JSON.stringify(a.live),
    all = apps.flatMap((x) => x.orders),
    os = main.includes(screen),
    inside = tabs.includes(screen) && screen !== "Главная";
  const cabinet = screen === "Обзор" || inside;
  const update = (patch) =>
    set(apps.map((x, i) => (i === id ? { ...x, ...patch } : x)));
  const change = (patch) => update({ draft: { ...d, ...patch } });
  const pages = (arr) => change({ pages: arr });
  const changePage = (patch) =>
    pages(d.pages.map((p, i) => (i === page ? { ...p, ...patch } : p)));
  const saveBlocks = (arr) => changePage({ blocks: arr });
  const move = (arr, i, delta) => {
    const next = arr.slice();
    next.splice(i + delta, 0, ...next.splice(i, 1));
    return next;
  };
  const close = () => open("");
  function go(dest, next = id) {
    feedback();
    close();
    select(next);
    screenTo(dest);
    preview("");
    pg(0);
    editing(false);
    filterBy("Все");
    scrollTo(0, 0);
  }
  function see(mode) {
    close();
    preview(mode);
    pg(0);
    scrollTo(0, 0);
  }
  const back = () =>
    dialog
      ? close()
      : view
        ? see("")
        : go(cabinet ? "list" : screen === "list" ? "Сервисы" : "list");
  useEffect(() => {
    if (!note) return;
    const t = setTimeout(() => toast(""), 2300);
    return () => clearTimeout(t);
  }, [note]);
  useEffect(() => {
    document.documentElement.dataset.theme = dark ? "dark" : "light";
  }, [dark]);
  const title = screen === "list" ? "Мои приложения" : screen;
  const arrange = (i, arr, fn, remove) => (
    <div className="arrows">
      {[-1, 1].map((delta) => (
        <button
          key={delta}
          aria-label={delta < 0 ? "Выше" : "Ниже"}
          disabled={!arr[i + delta]}
          onClick={() => fn(move(arr, i, delta))}
        >
          {delta < 0 ? <ArrowUp /> : <ArrowDown />}
        </button>
      ))}
      {remove && (
        <button aria-label="Удалить" onClick={remove}>
          <Trash2 />
        </button>
      )}
    </div>
  );
  const toggle = (label, key) => (
    <Row
      title={label}
      onClick={() => change({ [key]: !d[key] })}
      end={<b className={"switch " + (d[key] ? "on" : "")} />}
    />
  );
  const appIcon = (x) => (
    <div className={"mark " + (x.draft.shop ? "clay" : "forest")}>
      {x.name.slice(0, 1)}
    </div>
  );
  function renderBlock(b, i) {
    const editor = edit && !view;
    return (
      <article
        key={i}
        className={
          "piece " + (editor ? "editable " : "") + (b.large ? "large" : "")
        }
        onClick={
          editor
            ? () => {
                index(i);
                open("block");
              }
            : undefined
        }
      >
        {editor && (
          <button aria-label={"Править " + b.title} className="pencil">
            <PenLine size={15} />
          </button>
        )}
        {b.type === 0 ? (
          <div className="cover">
            <Photo n={b.photo} />
            <h2>{b.title}</h2>
          </div>
        ) : b.type === 2 ? (
          <>
            <Photo n={b.photo} />
            <small>{b.title}</small>
          </>
        ) : b.type === 3 ? (
          <>
            <h3>{b.title}</h3>
            <video
              controls={!editor}
              muted
              playsInline
              preload="metadata"
              src="media/plan.mp4#t=0.5"
            />
          </>
        ) : b.type === 5 ? (
          <div className="contact">
            <Phone /> {b.title}
          </div>
        ) : b.type === 4 ? (
          <p>{b.title}</p>
        ) : (
          <>
            <h3>{b.title}</h3>
            <div className={b.type === 1 ? "two" : "servicesList"}>
              {config.products.map((n) => (
                <div key={n}>
                  <Photo n={n} />
                  <b>{goods[n][0]}</b>
                  <small>{money(goods[n][1])}</small>
                  {config.shop && !editor && (
                    <button
                      className="buy"
                      onClick={() => {
                        update({ cart: [...a.cart, n] });
                        open("cart");
                      }}
                    >
                      В корзину
                    </button>
                  )}
                </div>
              ))}
              {!config.products.length && <small>Пока нет позиций</small>}
            </div>
          </>
        )}
      </article>
    );
  }
  const client = (
    <section className="client" style={{ "--brand": config.accent }}>
      <div className="line">
        <strong>{a.name}</strong>
        {!config.menu && config.pages.length > 1 && (
          <select
            aria-label="Перейти к странице"
            value={page}
            onChange={(e) => pg(+e.target.value)}
          >
            {config.pages.map((p, i) => (
              <option key={i} value={i}>
                {p.title}
              </option>
            ))}
          </select>
        )}
        {config.shop && (
          <button aria-label="Корзина" onClick={() => open("cart")}>
            <ShoppingCart /> {a.cart.length}
          </button>
        )}
      </div>
      {blocks.map(renderBlock)}
      {!blocks.length && <p>Страница пока пустая</p>}
      {edit && !view && (
        <Button onClick={() => open("add")}>＋ Добавить блок</Button>
      )}
      {config.menu && (
        <div className="clientNav">
          {config.pages.map(
            (p, i) =>
              p.visible && (
                <button key={i} aria-pressed={page === i} onClick={() => pg(i)}>
                  {p.title}
                </button>
              ),
          )}
          {config.shop && (
            <button onClick={() => open("cart")}>{config.cartLabel}</button>
          )}
        </div>
      )}
    </section>
  );
  function metrics(rows) {
    const points = rows
      .slice()
      .reverse()
      .map((o, i) => [
        (i * 300) / (rows.length - 1 || 1),
        80 -
          (65 * goods[o.product][1]) /
            Math.max(...rows.map((o) => goods[o.product][1])),
      ])
      .map((p) => p.join(","))
      .join(" ");
    return (
      <>
        <section className="panel">
          <small>Оплачено · за 30 дней</small>
          <h1>{money(sum(rows))}</h1>
          {rows.length > 1 ? (
            <>
              <svg viewBox="0 0 300 88" className="plot">
                <polygon
                  points={"0,88 " + points + " 300,88"}
                  fill="currentColor"
                  opacity=".09"
                />
                <polyline
                  points={points}
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="3"
                  strokeLinejoin="round"
                />
              </svg>
              <small>Суммы заказов по порядку</small>
            </>
          ) : (
            <p>Недостаточно данных для графика</p>
          )}
        </section>
        <div className="two">
          <div className="panel">
            <small>Заказы</small>
            <h2>{rows.length}</h2>
          </div>
          <div className="panel">
            <small>Средний чек</small>
            <h2>
              {money(
                Math.round(
                  sum(rows) / (rows.filter((o) => o.paid).length || 1),
                ),
              )}
            </h2>
          </div>
        </div>
      </>
    );
  }
  function orders(rows) {
    return (
      <>
        <div className="strip">
          {["Все", "Новый", "В работе", "Завершён"].map((f) => (
            <Button key={f} selected={filter === f} onClick={() => filterBy(f)}>
              {f}
            </Button>
          ))}
        </div>
        <section className="panel">
          {rows
            .filter((x) => filter === "Все" || filter === x.status)
            .map((x, i) => (
              <Row
                key={i}
                title={x.client + " · " + goods[x.product][0]}
                sub={x.status + " · " + (x.paid ? "Оплачен" : "Ждёт оплаты")}
                end={money(goods[x.product][1])}
                onClick={() => {
                  index(rows.indexOf(x));
                  open("order");
                }}
              />
            ))}
          {!rows.some((x) => filter === "Все" || filter === x.status) && (
            <p>Нет заказов</p>
          )}
        </section>
      </>
    );
  }
  const toolRows = (obj) =>
    Object.entries(obj).map(([k, [t, Icon]]) => (
      <Row key={k} icon={Icon} title={t} onClick={() => open(k)} />
    ));
  const chooser = apps.map((x, i) => (
    <Row
      key={i}
      icon={x.draft.shop ? ShoppingBag : Building2}
      title={x.name}
      sub={x.live ? "Опубликовано" : "Черновик"}
      end={i === id ? <Check /> : null}
      onClick={() => go(cabinet ? screen : "Обзор", i)}
    />
  ));
  return (
    <div className="tiyin-business business-workspace demo">
      <header>
        <button aria-label="Назад" onClick={back}>
          <ChevronLeft />
        </button>
        <div>
          <small>ДЕМО · TIYIN APPS</small>
          {cabinet ? (
            <button onClick={() => open("switch")}>
              {a.name}
              <ChevronsUpDown size={16} />
            </button>
          ) : (
            <b>TIYIN OS</b>
          )}
        </div>
        <button aria-label="Тема" onClick={() => theme(!dark)}>
          {dark ? <Sun /> : <Moon />}
        </button>
      </header>
      <main key={screen + id + view} className="ui-screen">
        {view ? (
          <>
            <div className="line">
              <h2>{view === "live" ? "Демо-публикация" : "Предпросмотр"}</h2>
              <Button onClick={() => see("")}>Закрыть</Button>
            </div>
            {client}
          </>
        ) : (
          <>
            <div className="line">
              <h1>{title}</h1>
              {screen === "list" && (
                <button
                  className="circle"
                  aria-label="Создать"
                  onClick={() => {
                    input("");
                    open("create");
                  }}
                >
                  <Plus />
                </button>
              )}
              {screen === "Приложение" && (
                <button
                  className="circle"
                  aria-label="Предпросмотр"
                  onClick={() => see("draft")}
                >
                  <Eye />
                </button>
              )}
            </div>
            {screen === "list" && (
              <>
                <small>Первое приложение бесплатно · тестовые данные</small>
                {apps.map((x, i) => (
                  <section className="panel appCard" key={i}>
                    <button className="cardTop" onClick={() => go("Обзор", i)}>
                      {appIcon(x)}
                      <span>
                        <b>{x.name}</b>
                        <small>
                          {x.draft.shop ? "Интернет-магазин" : "Компания"}
                        </small>
                      </span>
                      <ChevronRight />
                    </button>
                    <div className="line">
                      <span className="badge">
                        {!x.live
                          ? "Черновик"
                          : JSON.stringify(x.live) !== JSON.stringify(x.draft)
                            ? "Есть изменения"
                            : "● Опубликовано"}
                      </span>
                      <small>
                        {x.orders.length} зак. · {money(sum(x.orders))}
                      </small>
                    </div>
                    <div className="two">
                      <Button selected onClick={() => go("Приложение", i)}>
                        Приложение
                      </Button>
                      <Button onClick={() => go("Обзор", i)}>Обзор</Button>
                    </div>
                  </section>
                ))}
                <Button
                  onClick={() => {
                    input("");
                    open("create");
                  }}
                >
                  ＋ Создать приложение
                </Button>
              </>
            )}
            {screen === "Сервисы" && (
              <div className="two">
                {[
                  ["products", "Каталог"],
                  ["apps", "Мои приложения"],
                  ["payments", "Оплаты"],
                  ["delivery", "Доставка"],
                ].map(([k, t]) => (
                  <button
                    key={k}
                    className="tile"
                    onClick={() => (k === "apps" ? go("list") : open("scope"))}
                  >
                    {k === "apps" ? <Art /> : <ServiceArt kind={k} />}
                    <small>
                      TIYIN{" "}
                      {k === "products"
                        ? "CATALOG"
                        : k === "payments"
                          ? "PAY"
                          : k.toUpperCase()}
                    </small>
                    <b>{t}</b>
                  </button>
                ))}
              </div>
            )}
            {screen === "Обзор" && (
              <>
                {metrics(a.orders)}
                <section className="panel">
                  <Row
                    title="Клиенты"
                    icon={Users}
                    end={new Set(a.orders.map((o) => o.client)).size}
                    onClick={() => open("clients")}
                  />
                  <Row
                    title="Заказы"
                    icon={ShoppingBag}
                    onClick={() => go("Заказы")}
                  />
                  <Row
                    title="Версии приложения"
                    icon={History}
                    onClick={() => open("publish")}
                  />
                </section>
              </>
            )}
            {(screen === "Главная" || screen === "Финансы") && (
              <>
                {metrics(all)}
                <section className="panel">{chooser}</section>
              </>
            )}
            {(screen === "Входящие" || screen === "Заказы") &&
              orders(screen === "Заказы" ? a.orders : all)}
            {screen === "Приложение" && (
              <>
                <div className="line">
                  <Button selected={edit} onClick={() => editing(!edit)}>
                    {edit ? "Готово" : "Редактировать"}
                  </Button>
                  <Button onClick={() => open("publish")}>
                    {dirty ? "Опубликовать" : "Версии"}
                  </Button>
                </div>
                <small>
                  {dirty ? "Черновик · только в этой вкладке" : "Демо-версия"} ·{" "}
                  {active.title}
                </small>
                <div className="tools">
                  {Object.entries(tools).map(([k, [t, Icon]]) => (
                    <button key={k} onClick={() => open(k)}>
                      <Icon size={20} />
                      {t}
                    </button>
                  ))}
                </div>
                {client}
              </>
            )}
            {screen === "Управление" && (
              <>
                <section className="panel">{toolRows(controls)}</section>
                <section className="panel">
                  <Row
                    icon={Globe}
                    title="Черновик и публикация"
                    sub={dirty ? "Есть изменения" : "Версия актуальна"}
                    onClick={() => open("publish")}
                  />
                </section>
              </>
            )}
          </>
        )}
      </main>
      {!view && (
        <Navigation
          current={String(
            cabinet
              ? screen === "Обзор"
                ? 0
                : tabs.indexOf(screen)
              : screen === "list"
                ? 3
                : main.indexOf(screen),
          )}
          items={
            cabinet
              ? items(tabs, [Home, ShoppingBag, Smartphone, Settings2])
              : items(main, [Home, WalletCards, Inbox, LayoutGrid])
          }
          label="Навигация"
          onSelect={(n) =>
            go(cabinet ? (n === "0" ? "Обзор" : tabs[+n]) : main[+n])
          }
        />
      )}
      {note && (
        <div className="note" role="status">
          {note}
        </div>
      )}
      {dialog && (
        <Sheet key={dialog} title={dialog} close={close}>
          <div className="overflow-y-auto drawer">
            <h2>
              {tools[dialog]?.[0] ||
                controls[dialog]?.[0] ||
                {
                  scope: "Сервис бизнеса",
                  create: "Новое приложение",
                  switch: "Мои приложения",
                  block: "Изменить блок",
                  add: "Добавить блок",
                  order: "Заказ",
                  cart: "Корзина",
                  publish: "Версии приложения",
                  checkout: "Демо-оплата",
                  pick: "Выбрать фото",
                }[dialog]}
            </h2>
            {dialog === "create" && (
              <>
                <label>
                  Название
                  <input
                    maxLength={36}
                    placeholder="Например, Forma Home"
                    value={name}
                    onChange={(e) => input(e.target.value)}
                  />
                </label>
                <div className="two">
                  {["Магазин", "Компания"].map((t, i) => (
                    <Button
                      key={t}
                      selected={kind === !i}
                      onClick={() => choose(!i)}
                    >
                      {t}
                    </Button>
                  ))}
                </div>
                <small>
                  {kind
                    ? "Каталог, корзина и меню"
                    : "Фото, видео, услуги и контакты"}{" "}
                  · можно изменить позже
                </small>
                <button
                  className="primary"
                  disabled={!name.trim()}
                  onClick={() => {
                    const next = app(name.trim(), kind, true);
                    next.draft.products = [];
                    set([...apps, next]);
                    go("Приложение", apps.length);
                  }}
                >
                  Создать черновик
                </button>
              </>
            )}
            {dialog === "switch" && (
              <>
                {chooser}
                <Button onClick={() => go("list")}>Все приложения</Button>
              </>
            )}
            {dialog === "scope" && (
              <>
                <p>
                  В прототипе доступен сервис «Мои приложения». Остальные
                  сервисы работают в основном кабинете.
                </p>
                <Button selected onClick={() => go("list")}>
                  Мои приложения
                </Button>
              </>
            )}
            {dialog === "blocks" && (
              <>
                <small>{active.title} · нажмите название для правки</small>
                {blocks.map((b, i) => (
                  <div className="line" key={i}>
                    <button
                      onClick={() => {
                        index(i);
                        open("block");
                      }}
                    >
                      {b.title || labels[b.type]}
                    </button>
                    {arrange(i, blocks, saveBlocks, () =>
                      saveBlocks(blocks.filter((_, j) => j !== i)),
                    )}
                  </div>
                ))}
                <Button selected onClick={() => open("add")}>
                  ＋ Добавить блок
                </Button>
              </>
            )}
            {dialog === "add" &&
              labels.map((t, i) => (
                <Row
                  key={t}
                  icon={[Image, Package, Image, Video, Type, Phone, Layers][i]}
                  title={t}
                  onClick={() => {
                    saveBlocks([...blocks, block(i)]);
                    index(blocks.length);
                    open("block");
                  }}
                />
              ))}
            {dialog === "block" && blocks[idx] && (
              <>
                <label>
                  {labels[blocks[idx].type]}
                  <input
                    value={blocks[idx].title}
                    maxLength={96}
                    onChange={(e) =>
                      saveBlocks(
                        blocks.map((b, i) =>
                          i === idx ? { ...b, title: e.target.value } : b,
                        ),
                      )
                    }
                  />
                </label>
                {[0, 2].includes(blocks[idx].type) && (
                  <Row
                    icon={Image}
                    title="Заменить фото"
                    onClick={() => open("pick")}
                  />
                )}
                <Row
                  title="Размер"
                  sub={blocks[idx].large ? "Крупный" : "Стандартный"}
                  onClick={() =>
                    saveBlocks(
                      blocks.map((b, i) =>
                        idx === i ? { ...b, large: !b.large } : b,
                      ),
                    )
                  }
                />
                <Button onClick={() => open("blocks")}>
                  Порядок и удаление
                </Button>
                <Button selected onClick={close}>
                  Готово
                </Button>
              </>
            )}
            {dialog === "products" && (
              <>
                <small>
                  Общий каталог бизнеса. Отметьте позиции для этого приложения.
                </small>
                {goods.map(([t, p], i) => (
                  <button
                    className="row"
                    key={t}
                    onClick={() =>
                      change({
                        products: d.products.includes(i)
                          ? d.products.filter((n) => n !== i)
                          : [...d.products, i],
                      })
                    }
                  >
                    <Photo n={i} />
                    <span>
                      {t}
                      <small>{money(p)}</small>
                    </span>
                    {d.products.includes(i) ? <Check /> : <Plus />}
                  </button>
                ))}
                <Button selected onClick={close}>
                  Готово
                </Button>
              </>
            )}
            {(dialog === "media" || dialog === "pick") && (
              <>
                <small>
                  {dialog === "pick"
                    ? "Нажмите для замены"
                    : "Нажмите, чтобы добавить на страницу"}
                </small>
                <div className="two">
                  {goods.map(([t], i) => (
                    <button
                      key={i}
                      onClick={() => {
                        if (dialog === "pick") {
                          saveBlocks(
                            blocks.map((b, j) =>
                              idx === j ? { ...b, photo: i } : b,
                            ),
                          );
                          open("block");
                        } else {
                          saveBlocks([...blocks, block(2, t, i)]);
                          close();
                        }
                      }}
                    >
                      <Photo n={i} />
                    </button>
                  ))}
                </div>
                {dialog === "media" && (
                  <Row
                    icon={Video}
                    title="Видео · Эскиз студии"
                    sub="5 секунд"
                    onClick={() => {
                      saveBlocks([...blocks, block(3, "Эскиз студии")]);
                      close();
                    }}
                  />
                )}
              </>
            )}
            {dialog === "pages" && (
              <>
                {d.pages.map((p, i) => (
                  <Row
                    key={i}
                    title={p.title}
                    sub={p.blocks.length + " блоков"}
                    end={page === i ? <Check /> : null}
                    onClick={() => {
                      pg(i);
                      close();
                      scrollTo(0, 0);
                    }}
                  />
                ))}
                <Button
                  onClick={() => {
                    pages([
                      ...d.pages,
                      {
                        title: "Страница " + (d.pages.length + 1),
                        visible: true,
                        blocks: [],
                      },
                    ]);
                    pg(d.pages.length);
                    open("menu");
                  }}
                >
                  ＋ Добавить страницу
                </Button>
                {page > 0 && (
                  <Button
                    onClick={() => {
                      pages(d.pages.filter((_, i) => i !== page));
                      pg(0);
                      close();
                    }}
                  >
                    Удалить текущую страницу
                  </Button>
                )}
              </>
            )}
            {dialog === "menu" && (
              <>
                {toggle("Нижнее меню", "menu")}
                <small>
                  Страницы и названия пунктов. Первый пункт всегда доступен.
                </small>
                {d.pages.map((p, i) => (
                  <div className="line" key={i}>
                    <input
                      aria-label={"Страница " + (i + 1)}
                      value={p.title}
                      maxLength={20}
                      onChange={(e) =>
                        pages(
                          d.pages.map((x, j) =>
                            i === j ? { ...x, title: e.target.value } : x,
                          ),
                        )
                      }
                    />
                    {i > 0 && (
                      <button
                        aria-label="Видимость"
                        onClick={() =>
                          pages(
                            d.pages.map((x, j) =>
                              i === j ? { ...x, visible: !x.visible } : x,
                            ),
                          )
                        }
                      >
                        {p.visible ? "Скрыть" : "Показать"}
                      </button>
                    )}
                    {arrange(i, d.pages, (arr) => {
                      pg(arr.indexOf(active));
                      pages(
                        arr.map((x, j) => (j ? x : { ...x, visible: true })),
                      );
                    })}
                  </div>
                ))}
                {d.shop && (
                  <label>
                    Пункт корзины
                    <input
                      value={d.cartLabel}
                      maxLength={18}
                      onChange={(e) => change({ cartLabel: e.target.value })}
                    />
                  </label>
                )}
                <Button onClick={() => open("pages")}>
                  Управлять страницами
                </Button>
                <Button selected onClick={close}>
                  Готово
                </Button>
              </>
            )}
            {dialog === "color" && (
              <>
                <small>Фирменный цвет</small>
                <div className="line">
                  {["#805433", "#234941", "#134ccd", "#642966", "#191919"].map(
                    (c) => (
                      <button
                        aria-label={c}
                        className="swatch"
                        key={c}
                        style={{ background: c }}
                        onClick={() => change({ accent: c })}
                      >
                        {d.accent === c && <Check />}
                      </button>
                    ),
                  )}
                </div>
                {toggle("Корзина", "shop")}
                <Button selected onClick={close}>
                  Готово
                </Button>
              </>
            )}
            {dialog === "publish" && (
              <>
                <p>
                  Демонстрация в памяти вкладки. Рабочие приложения и адреса не
                  меняются.
                </p>
                <Row
                  icon={Eye}
                  title="Посмотреть черновик"
                  onClick={() => see("draft")}
                />
                {a.live && (
                  <Row
                    icon={Globe}
                    title="Опубликованная версия"
                    onClick={() => see("live")}
                  />
                )}
                {a.old && (
                  <Row
                    icon={History}
                    title="Вернуть предыдущую версию в черновик"
                    onClick={() => {
                      update({ draft: a.old });
                      pg(0);
                      close();
                      toast("Версия восстановлена в черновике");
                    }}
                  />
                )}
                {dirty && (
                  <Button
                    selected
                    onClick={() => {
                      if (
                        d.pages.some((p) => !p.title.trim()) ||
                        (d.shop && !d.cartLabel.trim())
                      ) {
                        toast("Заполните названия в меню");
                        return;
                      }
                      update({ live: d, old: a.live });
                      close();
                      toast("Опубликовано в демо");
                    }}
                  >
                    Опубликовать в демо
                  </Button>
                )}
              </>
            )}
            {dialog === "pay" && (
              <>
                <small>Подключения бизнеса · демонстрация</small>
                {toggle("Разрешить оплату по ссылке", "pay")}
                <p>В прототипе платёж не отправляется в банк.</p>
              </>
            )}
            {dialog === "ship" && (
              <>
                {toggle("Курьерская доставка", "ship")}
                <small>Самовывоз доступен всегда</small>
              </>
            )}
            {dialog === "bonus" && (
              <>
                {toggle("Участие в программе лояльности", "bonus")}
                <small>Правила и баланс остаются на уровне бизнеса</small>
              </>
            )}
            {dialog === "clients" && (
              <>
                {!a.orders.length && <p>Клиентов пока нет</p>}
                {[...new Set(a.orders.map((o) => o.client))].map((c) => (
                  <div className="line" key={c}>
                    {c}
                    <small>
                      Заказов · {a.orders.filter((o) => o.client === c).length}
                    </small>
                  </div>
                ))}
              </>
            )}
            {dialog === "promo" && (
              <>
                {toggle("Размещение в TIYIN App", "promo")}
                <p>Пример QR для рекламной кампании</p>
                <QRCodeSVG
                  value={"https://example.invalid/demo/" + id + "?ref=qr"}
                  size={142}
                  marginSize={3}
                />
                <small>Тестовый адрес без внешнего назначения</small>
              </>
            )}
            {dialog === "order" &&
              (() => {
                const record = (screen === "Заказы" ? a.orders : all)[idx];
                return (
                  <>
                    <strong>
                      {record.client} · {goods[record.product][0]}
                    </strong>
                    <p>
                      {money(goods[record.product][1])} ·{" "}
                      {record.paid ? "Оплачено" : "Без оплаты"}
                    </p>
                    <small>Статус демо-заказа</small>
                    {["Новый", "В работе", "Завершён"].map((t) => (
                      <Button
                        key={t}
                        selected={t === record.status}
                        onClick={() => {
                          set(
                            apps.map((x) => ({
                              ...x,
                              orders: x.orders.map((o) =>
                                o === record ? { ...o, status: t } : o,
                              ),
                            })),
                          );
                          close();
                        }}
                      >
                        {t}
                      </Button>
                    ))}
                  </>
                );
              })()}
            {dialog === "cart" && (
              <>
                {a.cart.length === 0 ? (
                  <p>Корзина пуста</p>
                ) : (
                  <>
                    {a.cart.map((n, i) => (
                      <Row
                        key={i}
                        title={goods[n][0]}
                        sub={money(goods[n][1])}
                        end={<Trash2 />}
                        onClick={() =>
                          update({ cart: a.cart.filter((_, j) => i !== j) })
                        }
                      />
                    ))}
                    <Button selected onClick={() => open("checkout")}>
                      К оформлению
                    </Button>
                  </>
                )}
              </>
            )}
            {dialog === "checkout" && (
              <>
                <h1>{money(a.cart.reduce((v, n) => v + goods[n][1], 0))}</h1>
                <p>
                  {config.ship ? "Курьер или самовывоз" : "Самовывоз"} ·{" "}
                  {config.pay ? "Оплата по ссылке" : "Оплата на месте"}
                </p>
                {config.bonus && <small>Программа лояльности включена</small>}
                <small>Демонстрация без списания и создания заказа</small>
                <Button
                  selected
                  onClick={() => {
                    update({ cart: [] });
                    close();
                    toast("Демо завершено · без списания");
                  }}
                >
                  {config.pay ? "Оплатить в демо" : "Завершить демо"}
                </Button>
              </>
            )}
          </div>
        </Sheet>
      )}
    </div>
  );
}
createRoot(document.getElementById("root")).render(<Demo />);
