"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { ArrowUpRight, Bell, Check, Grid2X2, Home, Inbox, Package, Search, Settings, ShoppingBag, Store, UserRound, Wallet } from "lucide-react";
import {
  Badge, BottomSheet, Button, Card, Checkbox, CompanyCard, EmptyState,
  ErrorState, Header, Input, Loading, MetricCard, ModuleCard, Navigation,
  OfflineBanner, ProductCard, Progress, Radio, SearchInput, SegmentedControl,
  Select, ServiceCard, Sheet, Switch, Tabs, Textarea, TiyinLogo, Toast,
  type ButtonVariant, type ToastProps,
} from "@/components/ui";
import "./studio.css";

const sections = ["Foundations", "Typography", "Buttons", "Icons", "Forms", "Cards",
  "Navigation", "Overlays", "Feedback", "Motion", "Themes", "Playground"] as const;
type Section = (typeof sections)[number];
const colors = [
  ["Carbon", "carbon", "#08090D"], ["Graphite", "graphite", "#202124"],
  ["Soft Gray", "soft-gray", "#F3F4F6"], ["Pure White", "white", "#FFFFFF"],
  ["Muted", "muted-color", "#858B98"], ["Electric Blue", "electric-blue", "#168BFF"],
  ["Success", "success", "#259B69"], ["Error", "error", "#D64545"],
  ["Warning", "warning", "#C78116"],
];
const typeSamples = [
  ["Display", "display", "32 / 700"], ["H1", "h1", "26 / 700"], ["H2", "h2", "22 / 600"],
  ["H3", "h3", "18 / 600"], ["Body", "body", "16 / 400"], ["Button", "button", "15 / 600"],
  ["Secondary", "secondary", "14 / 400"], ["Caption", "caption", "12 / 400"],
  ["Navigation", "navigation", "11 / 500"],
];
const buttonVariants: ButtonVariant[] = ["primary", "secondary", "outline", "ghost", "danger", "success"];
const tabs = [{ id: "home", label: "Главная" }, { id: "catalog", label: "Каталог" }, { id: "profile", label: "Профиль" }] as const;
const destinations = [
  { ...tabs[0], icon: <Home />, activeIcon: <Home fill="currentColor" strokeWidth={1} /> },
  { ...tabs[1], icon: <Grid2X2 />, activeIcon: <Grid2X2 fill="currentColor" strokeWidth={1} /> },
  { ...tabs[2], icon: <UserRound />, activeIcon: <UserRound fill="currentColor" strokeWidth={1} /> },
];
const screenNames = ["Кабинет бизнеса", "Витрина", "TIYIN App"] as const;
type Screen = (typeof screenNames)[number];

function Example({ name, code, use, children }: {
  name: string; code: string; use: string; children: ReactNode;
}) {
  return (
    <section className="studio-example">
      <h3 data-ui-type="h3">{name}</h3>
      <div className="studio-demo">{children}</div>
      <details><summary>Применение и код</summary><p>{use}</p><pre><code>{code}</code></pre></details>
    </section>
  );
}

export default function DesignSystemPage() {
  const [section, navigate] = useState<Section>("Foundations");
  const [theme, setTheme] = useState<"light" | "dark">("light");
  const [tab, setTab] = useState<(typeof tabs)[number]["id"]>("home");
  const [nav, setNav] = useState<"compact" | "standard" | "floating" | "capsule">("compact");
  const [tabStyle, setTabStyle] = useState<"underline" | "solid" | "pill">("underline");
  const [header, setHeader] = useState<"brand" | "page" | "action" | "store">("page");
  const [screen, setScreen] = useState<Screen>("Кабинет бизнеса");
  const [formState, setFormState] = useState("normal");
  const [buttonVariant, setButtonVariant] = useState<ButtonVariant>("primary");
  const [buttonSize, setButtonSize] = useState<"md" | "lg" | "icon">("md");
  const [loading, setLoading] = useState(false);
  const [mode, setMode] = useState<"auto" | "half" | "large" | "full">("half");
  const [overlay, setOverlay] = useState<"sheet" | "dialog" | null>(null);
  const [nested, setNested] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [guard, setGuard] = useState(false);
  const [toast, setToast] = useState<{ message: string; tone: ToastProps["tone"]; persist?: boolean }>();
  const closeToast = useCallback(() => setToast(undefined), []);
  const [motion, setMotion] = useState(0);
  const [delivery, setDelivery] = useState("pickup");
  const [cardLayout, setCardLayout] = useState<"grid" | "horizontal" | "compact">("grid");
  const pending = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  function save() {
    if (pending.current) return;
    pending.current = true;
    setLoading(true);
    timer.current = setTimeout(() => {
      pending.current = false;
      setLoading(false);
      setToast({ tone: "success", message: "Пример сохранён" });
    }, 700);
  }
  function closeOverlay() {
    setDirty(false);
    setGuard(false);
    setOverlay(null);
  }
  function canDismiss() {
    if (dirty) setGuard(true);
    return !dirty;
  }

  const fieldState = {
    disabled: formState === "disabled",
    loading: formState === "loading",
    readOnly: formState === "readonly",
    error: formState === "error" ? "Проверьте значение" : undefined,
  };

  return (
    <main className="studio" data-ui-theme={theme}>
      <Header variant="brand" action={
        <Button variant="secondary" onClick={() => setTheme(theme === "light" ? "dark" : "light")}>
          {theme === "light" ? "Тёмная тема" : "Светлая тема"}
        </Button>
      }>
        <TiyinLogo variant="icon" size="sm" /> TIYIN UI Studio
      </Header>
      <div className="studio-workspace">
        <nav aria-label="Разделы UI Studio" className="studio-sections">
          {sections.map(name => <button key={name} type="button" aria-current={name === section ? "page" : undefined}
            onClick={() => navigate(name)}>{name}</button>)}
        </nav>
        <div className="studio-content">
          <h1 data-ui-type="display">{section}</h1>
          {section === "Foundations" && <Example name="Палитра и геометрия" code={'<main data-ui-theme="light">…</main>'} use="Назначайте цвета по смыслу через токены выбранной темы.">
            <div className="studio-swatches">{colors.map(([name, token, hex]) =>
              <button key={token} type="button" aria-label={name + " " + hex} onClick={async () => {
                try {
                  await navigator.clipboard.writeText(hex);
                  setToast({ tone: "info", message: "Скопировано " + hex });
                } catch {
                  setToast({ tone: "info", message: hex });
                }
              }}>
                <i style={{ background: "var(--ui-" + token + ")" }} /><strong>{name}</strong><small>{hex}</small>
              </button>)}</div>
            <dl className="studio-spec">
              <div><dt>Сетка</dt><dd>4 px</dd></div><div><dt>Край экрана</dt><dd>12 px</dd></div>
              <div><dt>Между элементами</dt><dd>8 px</dd></div><div><dt>Карточки</dt><dd>6 px</dd></div>
              <div><dt>Поля и Dialog</dt><dd>12 px</dd></div><div><dt>Кнопки и Sheet</dt><dd>16 px</dd></div>
            </dl>
          </Example>}
          {section === "Typography" && <Example name="Onest" code={'<h1 data-ui-type="display">Қазақстан</h1>'} use="Выбирайте стиль по роли текста.">
            <ul className="studio-type">{typeSamples.map(([name, token, values]) =>
              <li key={token}><small>{name} · {values}</small><span data-ui-type={token}>Қазақстан · Покупки · Orders · 1 250 000 ₸</span></li>)}</ul>
          </Example>}
          {section === "Buttons" && <Example name="Действия" code={`<Button variant="${buttonVariant}" size="${buttonSize}" loading={saving}>Сохранить</Button>`} use="Для основной операции используйте Primary, для необратимой — Destructive.">
            <div className="studio-stack">
              {buttonVariants.map(variant => <Button key={variant} variant={variant} onClick={() => setButtonVariant(variant)}>{variant}</Button>)}
              <Button disabled>Disabled</Button><Button loading>Loading</Button>
            </div>
            <div className="studio-stack"><Select label="Размер" value={buttonSize} onChange={e => setButtonSize(e.target.value as typeof buttonSize)}>
              <option value="md">48 px</option><option value="lg">56 px</option><option value="icon">Icon Button</option>
            </Select>
            <Button variant={buttonVariant} size={buttonSize} onClick={save} loading={loading} aria-label="Сохранить пример"
              leftIcon={<Check />}>{buttonSize === "icon" ? null : "Сохранить"}</Button></div>
          </Example>}
          {section === "Icons" && <Example name="Интерфейс и бренд" code={'<Button size="icon" leftIcon={<Search />} aria-label="Поиск" />'} use="Иконка без текста должна иметь доступное название кнопки.">
            <div className="studio-stack">
              {[[Home, "Главная"], [Search, "Поиск"], [Store, "Компания"], [Bell, "Уведомления"], [ShoppingBag, "Корзина"]].map(([Icon, label]) => {
                const Glyph = Icon as typeof Home;
                return <Button key={String(label)} variant="secondary" size="icon" aria-label={String(label)}
                  leftIcon={<Glyph />} onClick={() => setToast({tone:"info", message:String(label)})} />;
              })}
              <TiyinLogo variant="icon" size="lg" />
            </div>
          </Example>}
          {section === "Forms" && <Example name="Поля и переключатели" code={'<Input label="Название" error={error} />\n<Switch label="Включить уведомления" />'} use="Указывайте подпись и сообщение рядом с полем.">
            <Select label="Состояние" value={formState} onChange={e => setFormState(e.target.value)}>
              <option value="normal">Обычное / Focus при выборе поля</option><option value="error">Error</option>
              <option value="disabled">Disabled</option><option value="readonly">Readonly</option><option value="loading">Loading</option>
            </Select>
            <div className="studio-form">
              <Input label="Название" defaultValue="Qazaq Coffee · Алматы" {...fieldState} />
              <SearchInput label="Поиск" placeholder="Товары и услуги" {...fieldState} />
              <Textarea label="Описание" rows={2} defaultValue="Қала орталығындағы шағын дүкен" {...fieldState} />
              <Select label="Город" disabled={fieldState.disabled || fieldState.readOnly} loading={fieldState.loading} error={fieldState.error}>
                <option>Алматы</option><option>Астана</option><option>Қарағанды</option>
              </Select>
              <Checkbox label="Показывать на витрине" defaultChecked disabled={fieldState.disabled || fieldState.readOnly} loading={fieldState.loading} />
              <Switch label="Принимать заказы" defaultChecked disabled={fieldState.disabled || fieldState.readOnly} loading={fieldState.loading} />
              <fieldset disabled={fieldState.disabled || fieldState.readOnly || fieldState.loading}>
                <legend>Получение заказа</legend>
                <Radio label="Самовывоз" name="delivery" defaultChecked /><Radio label="Доставка" name="delivery" />
              </fieldset>
              <SegmentedControl options={[{ value: "pickup", label: "Самовывоз" }, { value: "courier", label: "Курьер" }]}
                value={delivery} onChange={setDelivery} />
            </div>
          </Example>}
          {section === "Cards" && <Example name="Карточки" code={`<ProductCard title="Кофе" detail="8 900 ₸" layout="${cardLayout}" />`} use="Используйте карточку с подходящей семантикой и пропорциями.">
            <Select label="Компоновка товара" value={cardLayout} onChange={e => setCardLayout(e.target.value as typeof cardLayout)}>
              <option value="grid">Сетка 4:3</option><option value="horizontal">Горизонтальная</option><option value="compact">Компактная</option>
            </Select>
            <div className="studio-cards">
              <ProductCard title="Кофе «Алатау»" detail="8 900 ₸" layout={cardLayout} media={<Package />} />
              <ServiceCard title="Дегустация" detail="45 минут" media={<Wallet />} />
              <CompanyCard title="Qazaq Coffee" detail="Алматы · Кофейня" media={<Store />} />
              <ModuleCard title="Каталог" detail="12 позиций" media={<Grid2X2 />} />
              <MetricCard title="1 285 000 ₸" detail="Оборот за месяц" />
            </div>
          </Example>}
          {section === "Navigation" && <Example name="Навигация и вкладки" code={`<Navigation variant="${nav}" items={items} current={tab} onSelect={setTab} label="Разделы" />`} use="В основном меню оставляйте доступные названия. Для вкладок одного экрана используйте Tabs.">
            <div className="studio-form">
              <Select label="Нижнее меню" value={nav} onChange={e => setNav(e.target.value as typeof nav)}>
                {["compact","standard","floating","capsule"].map(item => <option key={item}>{item}</option>)}
              </Select>
              <Select label="Вкладки" value={tabStyle} onChange={e => setTabStyle(e.target.value as typeof tabStyle)}>
                {["underline","solid","pill"].map(item => <option key={item}>{item}</option>)}
              </Select>
              <Select label="Шапка" value={header} onChange={e => setHeader(e.target.value as typeof header)}>
                {["brand","page","action","store"].map(item => <option key={item}>{item}</option>)}
              </Select>
            </div>
            <div className="studio-device">
              <Header variant={header} action={header === "action" ? <Button size="icon" aria-label="Настройки" leftIcon={<Settings />} /> : null}>
                {(header === "brand" || header === "store") && <TiyinLogo variant="icon" size="sm" />}
                {tabs.find(item => item.id === tab)?.label}
              </Header>
              <Tabs items={tabs} value={tab} onChange={setTab} variant={tabStyle} label="Вкладки" />
              <Navigation items={destinations} current={tab} onSelect={setTab} label="Пример нижнего меню" variant={nav} />
            </div>
          </Example>}
          {section === "Overlays" && <Example name="Bottom Sheet и Dialog" code={`<BottomSheet mode="${mode}" open={open} title="Настройки" onClose={close} />`} use="Используйте Sheet для контекстных действий. Для компактного подтверждения используйте Dialog.">
            <Select label="Высота панели" value={mode} onChange={e => setMode(e.target.value as typeof mode)}>
              {["auto", "half", "large", "full"].map(item => <option key={item}>{item}</option>)}
            </Select>
            <div className="studio-stack"><Button onClick={() => setOverlay("sheet")}>Открыть Bottom Sheet</Button>
              <Button variant="outline" onClick={() => setOverlay("dialog")}>Открыть Dialog</Button></div>
          </Example>}
          {section === "Feedback" && <Example name="Состояния и уведомления" code={'<Toast tone="warning" placement="top" duration={null} … />\n<Loading variant="skeleton" label="Загрузка" />'} use="Критичные уведомления сохраняйте до закрытия. При загрузке сохраняйте геометрию содержимого.">
            <div className="studio-stack">{(["success","error","warning","info"] as const).map(tone =>
              <Button key={tone} variant="outline" onClick={() => setToast({ tone, message: "Уведомление · " + tone, persist: tone === "error" })}>{tone}</Button>)}</div>
            <div className="studio-form">
              {(["skeleton","pulse","spinner"] as const).map(variant => <div key={variant}><p>{variant}</p><Loading variant={variant} label={variant} /></div>)}
              <EmptyState title="Пока нет заказов" icon={<Inbox />} />
              <ErrorState title="Не удалось обновить" retry={save} />
              <OfflineBanner>Нет подключения к сети</OfflineBanner>
              <Progress value={62} label="Загружено 62 процента" />
              <div className="studio-stack"><Badge tone="success">Готово</Badge><Badge tone="blue">В работе</Badge></div>
            </div>
          </Example>}
          {section === "Motion" && <Example name="Движение" code={'transition: scale var(--ui-action-time) var(--ui-ease);'} use="Учитывайте системное ограничение движения. Переход между страницами по умолчанию мгновенный.">
            <Button onClick={() => setMotion(value => value + 1)}>Повторить переход</Button>
            <div key={motion} className="studio-motion"><Card>Появление · 240 мс</Card></div>
            <dl className="studio-spec"><div><dt>Кнопки</dt><dd>180 мс</dd></div><div><dt>Карточки</dt><dd>200 мс</dd></div><div><dt>Панель</dt><dd>440 мс</dd></div></dl>
          </Example>}
          {section === "Themes" && <Example name="Светлая и тёмная темы" code={'<div data-ui-theme="dark"><Button>Действие</Button></div>'} use="Тема меняет семантические цвета, сохраняя структуру интерфейса.">
            <div className="studio-form">{(["light", "dark"] as const).map(name =>
              <div className="studio-theme-card" key={name} data-ui-theme={name}><strong>{name === "light" ? "Светлая" : "Тёмная"}</strong><Input label="Поиск" /><Button onClick={() => setTheme(name)}>Применить</Button></div>)}</div>
          </Example>}
          {section === "Playground" && <Example name="Экраны TIYIN" code={'<Header variant="store">Qazaq Coffee</Header>\n<ProductCard title="Алатау" detail="8 900 ₸" />'} use="Экраны используют экспортируемые компоненты и демонстрационные данные.">
            <Tabs items={screenNames.map(name => ({id:name,label:name}))} value={screen} onChange={setScreen} label="Тестовый экран" />
            <div className="studio-device studio-playground">
              <Header variant={screen === "Витрина" ? "store" : "brand"} action={
                <Button size="icon" variant="secondary" onClick={() => setOverlay("sheet")} aria-label="Действия" leftIcon={<ArrowUpRight />} />
              }>{screen === "Витрина" ? "Qazaq Coffee" : screen}</Header>
              {tab === "profile" ? <Input label="Имя" defaultValue="Айгүл Әбілова" /> :
                screen === "Кабинет бизнеса" ? <>
                  <MetricCard title="1 285 000 ₸" detail="Оборот за месяц" /><ModuleCard title="Каталог" detail="12 позиций" />
                </> : screen === "Витрина" ? <>
                  <SearchInput label="Меню" placeholder="Найти товар" /><ProductCard title="Кофе «Алатау»" detail="8 900 ₸" media={<Package />} onClick={() => setOverlay("sheet")} />
                </> : <>
                  <CompanyCard title="Qazaq Coffee" detail="Алматы · Кофейня" media={<Store />} /><ModuleCard title="Кабинет бизнеса" detail="Заказы и финансы" />
                </>}
              <Navigation items={destinations} current={tab} onSelect={setTab} label="Навигация тестового экрана" variant="compact" />
            </div>
          </Example>}
        </div>
      </div>
      {overlay === "dialog" && <Sheet title="Подтверждение" close={closeOverlay} mode="auto" presentation="dialog">
        <div className="studio-dialog"><h2 data-ui-type="h2">Подтверждение</h2><p>Применить изменения в примере?</p><Button onClick={closeOverlay}>Подтвердить</Button></div>
      </Sheet>}
      {overlay === "sheet" && <BottomSheet open title="Настройки примера" mode={mode} onModeChange={setMode} canDismiss={canDismiss} onClose={closeOverlay}>
        <div className="studio-dialog">
          <Input label="Название" placeholder="Введите название" onChange={() => setDirty(true)} />
          {guard && <p role="alert">Изменения ещё не сохранены.</p>}
          <Button onClick={() => setNested(true)}>Открыть вложенную панель</Button>
          {guard && <Button variant="danger" onClick={closeOverlay}>Выйти без сохранения</Button>}
          <Button variant="secondary" onClick={closeOverlay}>Готово</Button>
          {nested && <BottomSheet open title="Дополнительные настройки" mode="half" onClose={() => setNested(false)}>
            <Switch label="Уведомления" /><Button onClick={() => setNested(false)}>Вернуться</Button>
          </BottomSheet>}
        </div>
      </BottomSheet>}
      <Toast open={!!toast} message={toast?.message ?? ""} tone={toast?.tone}
        duration={toast?.persist ? null : 2000} placement="top" onClose={closeToast} />
    </main>
  );
}
