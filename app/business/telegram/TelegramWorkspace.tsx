"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { BarChart3, Bell, Bot, ChevronDown, ChevronLeft, CirclePlus, ImagePlus, Megaphone,
  Package, Plus, RefreshCw, Send, Type, Users, Video } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { StorefrontTelegram } from "@/app/dashboard/StorefrontTelegram";
import { TelegramPostPreview } from "@/app/dashboard/TelegramBotManagement";
import { TelegramInsets } from "@/app/business/os/TelegramInsets";
import { Button } from "@/components/ui/Button";
import { Card, MenuRow } from "@/components/business-ui";
import { Sheet } from "@/components/ui/Sheet";
import { useTelegramBack } from "@/components/ui/interaction";
import { getSupabaseClient } from "@/lib/supabaseClient";
import { appDestination, appWorkspaceHref } from "@/lib/tiyinAppsNavigation";
import type { TelegramPost } from "@/lib/shopTelegram";

type Shop = { id: string; businessId: string; name: string; botId?: number; username?: string };
type Product = { id: string; name: string; price: number; description?: string; image_url?: string };
type Destination = { id: string; kind: "channel" | "group"; title: string };
type Entry = { id: string; title: string; date: string; cancelled: boolean; expanded: boolean;
  audience: boolean; counts: Record<string, number>; destinations: (Destination & { state: string })[] };
type Overview = { destinations: Destination[]; history: Entry[]; audience: number; reachable: number;
  invite: string; enabled: boolean; miniApp: boolean | null };
type Panel = "bot" | "channel" | "group" | "invite" | "stats" | "commands";
const formats = [[Package, "Товар"], [ImagePlus, "Фото"], [Video, "Видео"], [Type, "Текст"]] as const;
const ctas = ["Купить", "Открыть магазин", "Подробнее", ""];
const chatLabels = { channel: "Канал", group: "Группа" };
const statusNames: Record<string, string> = { queued: "В очереди", sending: "Отправляется", sent: "Отправлено",
  failed: "Ошибка", uncertain: "Получение не подтверждено", skipped: "Пропущено" };
const commandLabels = { start: "Открыть магазин", subscribe: "Подписаться на новости", unsubscribe: "Отписаться от новостей" };
const field = "w-full rounded-xl bg-white px-3 py-3 border border-slate-300 text-sm";
const root = "/business/telegram";

export type TelegramDemo = { shops: Shop[]; overview: Overview; products: Product[] };
function appHref(app: string, compose = false, product?: string, fromOs?: boolean) {
  return root + "?" + new URLSearchParams({ app, ...(compose ? { compose: "1" } : {}), ...(product ? { product } : {}), ...(fromOs ? { from: "os" } : {}) });
}
async function request(action: string, shop?: Shop, body?: Record<string, unknown> | FormData) {
  const { data: { session } } = await getSupabaseClient().auth.getSession();
  if (!session) {
    location.assign("/auth?returnTo=" + encodeURIComponent(location.pathname + location.search));
    throw new Error("Войдите в кабинет бизнеса.");
  }
  const scope: Record<string, string> = shop ? { businessId: shop.businessId, appId: shop.id, botId: String(shop.botId) } : {};
  const params: Record<string, string> = { ...scope, action };
  if (body instanceof FormData) Object.entries(params).forEach(([key, value]) => body.set(key, value));
  const response = await fetch("/api/telegram/managed/settings" + (body ? "" : "?" + new URLSearchParams(params)), {
    method: body ? "POST" : "GET", cache: "no-store",
    headers: { authorization: "Bearer " + session.access_token, ...(body instanceof FormData ? {} : { "content-type": "application/json" }) },
    body: body instanceof FormData ? body : body ? JSON.stringify({ ...params, ...body }) : undefined,
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || "Не удалось загрузить данные Telegram.");
  return result;
}

function Tile({ icon, title, detail, selected, onClick, disabled }: {
  icon: ReactNode; title: string; detail?: string; selected?: boolean; onClick: () => void; disabled?: boolean;
}) {
  return <Button variant={selected ? "soft" : "secondary"} disabled={disabled} aria-pressed={selected}
    className="!h-auto min-h-16 flex-col !gap-1 !rounded-xl !px-1 py-2 !whitespace-normal text-center"
    onClick={onClick}><span className="text-tiyin-blue">{icon}</span>{title}
    {detail && <span className="tb-muted text-xs font-normal">{detail}</span>}</Button>;
}

export function TelegramWorkspace({ appId, catalogProduct, compose, enabled, demo, fromApps, fromOs }: {
  appId?: string; catalogProduct?: string; compose: boolean; enabled: boolean; demo?: TelegramDemo; fromApps?: boolean; fromOs?: boolean;
}) {
  const router = useRouter();
  const [shops, setShops] = useState<Shop[] | null>(demo?.shops ?? null);
  const [demoApp, setDemoApp] = useState(appId);
  const [demoCompose, setDemoCompose] = useState(compose);
  const [error, setError] = useState("");
  useEffect(() => {
    if (!enabled || demo) return;
    let active = true;
    request("workspace").then(result => { if (active) setShops(result.shops); })
      .catch(e => { if (active) setError(e.message); });
    return () => { active = false; };
  }, [enabled, demo]);
  const shop = shops?.find(item => item.id === (demo ? demoApp : appId));
  const returnApp = fromApps && appDestination(appId, "home");
  const returnHref = returnApp ? appWorkspaceHref(returnApp.app) : fromOs ? "/business?service=workspace" : "/business";
  const go = (id?: string, edit = false) => {
    if (demo) { setDemoApp(id); setDemoCompose(edit); }
    else router.push(id ? appHref(id, edit, edit ? catalogProduct : undefined, fromOs) :
      root + (catalogProduct ? "?compose=1&product=" + encodeURIComponent(catalogProduct) : ""));
  };
  const back = () => {
    if (shop && (demo ? demoCompose : compose)) go(shop.id);
    else if (returnApp || fromOs || !shop) router.push(returnHref);
    else go();
  };
  useTelegramBack(back);
  return <TelegramInsets workspace><main className="tiyin-business business-workspace min-h-dvh bg-tiyin-bg px-3 pb-8">
    <div className="mx-auto max-w-lg tb-stack py-3">
      <header className="flex items-center gap-3">
        {shop ? <Button size="icon" variant="secondary" aria-label="Назад"
          onClick={back}><ChevronLeft /></Button>
          : <Link href={returnHref} className="tb-icon" aria-label="Кабинет TIYIN"><ChevronLeft /></Link>}
        <h1 className="text-xl font-bold">{shop && (demo ? demoCompose : compose) ? "Новая публикация" : "TIYIN TELEGRAM"}</h1>
        {demo && <small>Синтетические данные</small>}
      </header>
      {!enabled ? <p role="status">TIYIN TELEGRAM пока не включён.</p> :
        error ? <p role="alert">{error}</p> : !shops ? <p role="status">Загружаем витрины…</p> :
        shop ? <ShopScreen key={shop.id + (demo ? demoCompose : compose)} shop={shop}
          compose={demo ? demoCompose : compose} productId={catalogProduct}
          choose={() => go()} create={() => go(shop.id, true)} finish={() => go(shop.id)}
          demo={demo} reloadShops={() => request("workspace").then(result => setShops(result.shops)).catch(e => setError(e.message))} /> :
        <><h2 className="text-base font-semibold">Выберите витрину</h2>
          {shops.length ? <Card>{shops.map(item => <MenuRow key={item.id}
            title={item.name} icon={<Package />} description={item.username ? "@" + item.username : "Бот не подключён"}
            onClick={() => go(item.id, compose || !!catalogProduct)} />)}</Card> :
            <p className="tb-muted">Опубликуйте витрину в <Link className="text-tiyin-blue" href="/business?service=apps">TIYIN APPS</Link>.</p>}
        </>}
    </div>
  </main></TelegramInsets>;
}

function ShopScreen({ shop, compose, productId, choose, create, finish, demo, reloadShops }: {
  shop: Shop; compose: boolean; productId?: string; choose: () => void; create: () => void;
  finish: () => void; demo?: TelegramDemo; reloadShops: () => void;
}) {
  const [overview, setOverview] = useState<Overview | null>((shop.botId ? demo?.overview : undefined) ?? null);
  const [panel, setPanel] = useState<Panel | null>(null);
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [chat, setChat] = useState("");
  const [invite, setInvite] = useState("");
  const [labels, setLabels] = useState(commandLabels);
  const running = useRef(false);
  const operation = useRef("");
  const botPath = root + "/" + shop.id + "/" + shop.botId + "?from=telegram&business=" + shop.businessId;
  const load = useCallback(async () => {
    if (demo || !shop.botId) return;
    const data = await request("workspace-overview", shop);
    setOverview(data);
  }, [shop, demo]);
  useEffect(() => { void load().catch(e => setError(e.message)); }, [load]);
  useEffect(() => {
    if (!compose && location.hash === "#publications") document.getElementById("publications")?.scrollIntoView();
  }, [compose, shop.id]);
  const run = async (fn: () => Promise<void>) => {
    if (running.current) return;
    running.current = true; setBusy(true); setError(""); setNote("");
    try { await fn(); } catch (e) { setError(e instanceof Error ? e.message : "Повторите попытку."); }
    finally { running.current = false; setBusy(false); }
  };
  const open = (next: Panel) => { operation.current = ""; setChat(""); setInvite(""); setError(""); setNote(""); setPanel(next); };
  const connected = panel === "channel" || panel === "group" ? overview?.destinations.find(d => d.kind === panel) : undefined;
  const chatAction = (action: string) => void run(async () => {
    if (demo) { setNote("Действие доступно в подключённой тестовой среде."); return; }
    const result = await request("workspace-" + action, shop, { kind: panel, chat });
    if (action === "invite") setInvite(result.url);
    else if (action === "check") setNote("Права подтверждены Telegram.");
    else await load();
  });
  const message = <>{error && <p role="alert">{error}</p>}{note && <p role="status">{note}</p>}</>;
  if (compose && shop.botId) return <><Composer key={shop.id} shop={shop} productId={productId}
    overview={overview} finish={finish} demo={demo} />{message}</>;

  return <>
    <div className="flex items-center gap-3">
      {!demo ? <img className="size-12 rounded-xl" width={48} height={48} src={"/apps/" + shop.id + "/192.png"} alt="" /> :
        <span className="tb-icon"><Package /></span>}
      <div className="min-w-0">
        <button className="flex min-h-11 items-center gap-2 text-left text-lg font-semibold" onClick={choose}>
          {shop.name}<ChevronDown size={16} /></button>
        <p className="tb-muted text-sm">Представительство в Telegram</p>
      </div>
    </div>
    {compose && !shop.botId && <p role="status">Подключите бота, чтобы опубликовать товар.</p>}
    <div className="grid grid-cols-3 gap-2">
      <Tile icon={<Bot size={23} />} title="Бот" detail={shop.botId ? "Подключён" : "Подключить"} onClick={() => open("bot")} />
      <Tile icon={<Megaphone size={23} />} title="Канал" detail={overview?.destinations.find(d => d.kind === "channel")?.title || "Подключить"}
        onClick={() => open("channel")} />
      <Tile icon={<Users size={23} />} title="Группа" detail={overview?.destinations.find(d => d.kind === "group")?.title || "Подключить"}
        onClick={() => open("group")} />
    </div>
    <Button fullWidth leftIcon={<Plus size={19} />} onClick={() => shop.botId ? create() : open("bot")}>Новая публикация</Button>
    <div className="grid grid-cols-4 gap-2">
      <Tile icon={<Send size={21} />} title="Рассылка" onClick={() => demo ? create() : shop.botId ? location.assign(botPath + "&section=campaigns") : open("bot")} />
      <Tile icon={<Users size={21} />} title="Пригласить" onClick={() => open("invite")} />
      <Tile icon={<Bell size={21} />} title="Уведомления" onClick={() => !demo && shop.botId ? location.assign(botPath + "&section=notifications") : open("bot")} />
      <Tile icon={<BarChart3 size={21} />} title="Статистика" onClick={() => open("stats")} />
    </div>
    {!panel && message}
    <section id="publications" className="tb-stack">
      <div className="flex items-center justify-between"><h2 className="font-semibold">Публикации</h2>
        {shop.botId && <Button size="icon" variant="ghost" aria-label="Обновить публикации" loading={busy} onClick={() => void run(load)}><RefreshCw size={18} /></Button>}</div>
      {overview?.history.length ? <Card>{overview.history.map(entry => <div key={entry.id} className="space-y-1 px-3 py-3">
        <strong className="break-words">{entry.title}</strong>
        <p className="tb-muted text-xs">{new Date(entry.date).toLocaleString("ru-KZ")}{entry.cancelled ? " · Отменено" : ""}</p>
        {entry.destinations.map(target => <p key={target.id} className="text-sm">{target.title} · {statusNames[target.state]}</p>)}
        {entry.audience && <p className="text-sm">Подписчики · {Object.entries(entry.counts).filter(([, n]) => n > 0)
          .map(([state, n]) => (statusNames[state] ?? state) + " " + n).join(" · ") || (!entry.expanded ? "Ожидает очереди" : "Нет отправок")}</p>}
      </div>)}</Card> : <p className="tb-muted py-2">{overview || !shop.botId ? "Публикаций пока нет." : "Загружаем публикации…"}</p>}
    </section>
    {panel && <Sheet title={panel === "channel" || panel === "group" ? chatLabels[panel] :
      ({ bot: "Бот", invite: "Пригласить клиентов", stats: "Статистика", commands: "Команды" } as const)[panel]}
      close={() => { if (!busy) setPanel(null); }} busy={busy}>
      <div className="tb-stack">
        {message}
        {panel === "bot" && (demo ? <p>Бот тестовой витрины подключён.</p> : <>
          {shop.botId && <>
            <Card><MenuRow title="Оформление и приветствие" icon={<Bot />} href={botPath} />
              <MenuRow title="Команды" icon={<Type />} onClick={() => {
                open("commands"); void run(async () => {
                  const result = await request("commands", shop);
                  setLabels(Object.fromEntries(Object.entries(commandLabels).map(([command, label]) =>
                    [command, result.commands.find((item: { command: string }) => item.command === command)?.description || label])) as typeof commandLabels);
                });
              }} /></Card>
            <p className="tb-muted text-sm">{overview?.miniApp === true ? "Main Mini App подключено" :
              overview?.miniApp === false ? "Настройте Main Mini App в BotFather" : "Статус Main Mini App не подтверждён"}</p>
          </>}
          {!shop.botId && <><StorefrontTelegram business={shop.businessId} appId={shop.id} name={shop.name} />
            <Button variant="secondary" onClick={reloadShops}>Проверить подключение</Button></>}
        </>)}
        {panel === "commands" && <>
          {Object.entries(labels).map(([key, label]) => <label key={key}>/{key}<input className={field} maxLength={128} value={label}
            onChange={e => setLabels({ ...labels, [key]: e.target.value })} /></label>)}
          <Button loading={busy} onClick={() => void run(async () => {
            await request("commands", shop, { labels }); setNote("Команды сохранены в Telegram.");
          })}>Сохранить</Button>
        </>}
        {(panel === "channel" || panel === "group") && (!shop.botId ? <p>Сначала подключите бота.</p> : connected ? <>
          <p><strong>{connected.title}</strong></p>
          <Button variant="secondary" disabled={busy} onClick={() => chatAction("check")}>Проверить права</Button>
          <Button variant="secondary" disabled={busy} onClick={() => chatAction("invite")}>Создать приглашение</Button>
          {invite && <a className="text-tiyin-blue break-all" href={invite} target="_blank" rel="noreferrer">{invite}</a>}
          <Button disabled={busy || !overview?.miniApp} onClick={() => void run(async () => {
            if (!confirm("Опубликовать и закрепить ссылку на магазин?")) return;
            if (demo) { setNote("Предпросмотр закрепления."); return; }
            operation.current ||= crypto.randomUUID();
            await request("workspace-publish", shop, { confirmed: true, operationId: operation.current, kind: "publication",
              post: { text: "Открыть магазин «" + shop.name + "»" }, pin: true, targets: [panel] });
            setNote("Публикация и закрепление поставлены в очередь."); await load();
          })}>Закрепить магазин</Button>
          <Button variant="danger" disabled={busy} onClick={() => { if (confirm("Отключить этот чат от витрины?")) chatAction("disconnect"); }}>Отключить</Button>
        </> : <>
          <p>Добавьте бота в существующий чат как администратора. Для подключения ваш Telegram должен быть привязан к TIYIN ID, а у вас должны быть права администратора чата.</p>
          <label className="text-sm">Адрес чата<input className={field} placeholder="@username или ссылка на сообщение" value={chat}
            onChange={e => setChat(e.target.value)} /></label>
          <Button loading={busy} disabled={!chat.trim()} onClick={() => chatAction("connect")}>Подключить</Button>
        </>)}
        {panel === "invite" && (overview?.invite ? <>
          <a className="text-tiyin-blue break-all" href={overview.invite} target="_blank" rel="noreferrer">{overview.invite}</a>
          <Button variant="secondary" onClick={() => void run(async () => { await navigator.clipboard.writeText(overview.invite); setNote("Ссылка скопирована."); })}>Копировать ссылку</Button>
        </> : <p>Подключите бота, чтобы получить ссылку.</p>)}
        {panel === "stats" && (overview ? <>
          <p>Доступно личных чатов · {overview.reachable}</p><p>Согласились на рассылку · {overview.audience}</p>
        </> : <p>Статистика доступна после подключения бота.</p>)}
      </div>
    </Sheet>}
  </>;
}

function Composer({ shop, productId, overview, finish, demo }: {
  shop: Shop; productId?: string; overview: Overview | null; finish: () => void; demo?: TelegramDemo;
}) {
  const [format, setFormat] = useState(0);
  const [products, setProducts] = useState<Product[] | null>(demo?.products ?? null);
  const [selected, setSelected] = useState(productId || "");
  const [post, setPost] = useState<TelegramPost>({ text: "" });
  const [media, setMedia] = useState("");
  const [cta, setCta] = useState("Купить");
  const [targets, setTargets] = useState<string[]>([]);
  const [confirming, setConfirming] = useState(false);
  const [productPicker, setProductPicker] = useState(false);
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [queued, setQueued] = useState(false);
  const operation = useRef("");
  const locked = useRef(false);
  const input = useRef<HTMLInputElement>(null);
  const item = format === 0 ? products?.find(p => p.id === selected) : undefined;
  useEffect(() => {
    if (demo) return;
    let active = true;
    request("products", shop).then(result => { if (active) setProducts(result.products); })
      .catch(e => { if (active) setError(e.message); });
    return () => { active = false; };
  }, [shop, demo]);
  useEffect(() => () => { if (media) URL.revokeObjectURL(media); }, [media]);

  async function run(fn: () => Promise<void>) {
    if (locked.current) return;
    locked.current = true; setBusy(true); setError("");
    try { await fn(); } catch (e) { setError(e instanceof Error ? e.message : "Не удалось выполнить действие."); }
    finally { locked.current = false; setBusy(false); }
  }
  function changeFormat(next: number) {
    setFormat(next); setMedia(""); setPost(p => ({ text: p.text }));
    setCta(next === 0 ? "Купить" : "Открыть магазин");
  }
  function attach(file: File) {
    void run(async () => {
      if (file.size > 12 * 1024 * 1024) throw new Error("Максимальный размер файла — 12 МБ.");
      if (format === 2 ? file.type !== "video/mp4" : !["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
        throw new Error(format === 2 ? "Выберите видео MP4." : "Выберите фото JPG, PNG или WebP.");
      }
      const form = new FormData(); form.set("file", file);
      const result = demo ? { media: { kind: format === 2 ? "video" : "photo", path: "" } } : await request("upload", shop, form);
      setPost(p => ({ ...p, media: result.media })); setMedia(URL.createObjectURL(file));
    });
  }
  const audiences = [
    { key: "channel", title: "Канал", available: overview?.destinations.some(item => item.kind === "channel") },
    { key: "group", title: "Группа", available: overview?.destinations.some(item => item.kind === "group") },
    { key: "bot", title: "Подписчики бота с согласием", available: !!overview?.audience },
  ];
  const invalid = busy || !overview?.enabled || !targets.length || (format === 0 ? !item : format === 3 && !post.text.trim()) ||
    ((format === 1 || format === 2) && !post.media) || (!!cta && !overview?.miniApp && targets.some(id => id !== "bot"));
  const publish = () => void run(async () => {
    if (invalid) return;
    operation.current ||= crypto.randomUUID();
    if (!demo) await request("workspace-publish", shop, {
      kind: item ? "product" : "publication", productId: item?.id, post, cta, confirmed: true, operationId: operation.current,
      audience: targets.includes("bot"), targets: targets.filter(id => id !== "bot"),
    });
    setQueued(true); setConfirming(false);
  });
  if (queued) return <>
    <p role="status">{demo ? "Предпросмотр отправки завершён. В Telegram ничего не отправлено." :
      "Публикация в очереди. Подтверждение Telegram появится в истории."}</p>
    <Button onClick={finish}>К публикациям</Button>
  </>;
  return <>
    {error && <p role="alert">{error}</p>}
    <div className="grid grid-cols-4 gap-2" aria-label="Формат публикации">{formats.map(([Icon, name], index) =>
      <Tile key={name} icon={<Icon size={22} />} title={name} selected={format === index} disabled={busy} onClick={() => changeFormat(index)} />)}</div>
    {format === 0 && <>
      <Button variant="secondary" fullWidth disabled={!products} onClick={() => { setQuery(""); setProductPicker(true); }}>
        {item?.name || (products ? "Выбрать товар из каталога" : "Загружаем каталог…")}
      </Button>
      {productId && products && !item && <p className="tb-muted text-sm">Товар из каталога не опубликован в этой витрине.</p>}
    </>}
    {(format === 1 || format === 2) && <>
      <input ref={input} type="file" hidden accept={format === 1 ? "image/jpeg,image/png,image/webp" : "video/mp4"}
        onChange={event => { const file = event.target.files?.[0]; if (file) attach(file); event.target.value = ""; }} />
      <Button variant="secondary" loading={busy} leftIcon={<CirclePlus size={18} />} onClick={() => input.current?.click()}>
        {media ? "Заменить медиа" : format === 1 ? "Добавить фото" : "Добавить видео"}
      </Button>
    </>}
    <label className="space-y-1 text-sm"><span>Текст публикации</span>
      <textarea className={field} rows={4} maxLength={format === 0 ? 360 : format === 3 ? 3800 : 800}
        placeholder="Напишите сообщение" value={post.text} onChange={event => setPost({ ...post, text: event.target.value })} />
    </label>
    <label className="space-y-1 text-sm"><span>Кнопка</span>
      <select className={field} value={cta} onChange={event => setCta(event.target.value)}>
        {ctas.map(value => <option value={value} key={value}>{value || "Без кнопки"}</option>)}
      </select>
    </label>
    <section className="space-y-2"><h2 className="font-semibold">Как увидят клиенты</h2>
      <TelegramPostPreview post={post} item={item} media={media} buttons={cta ? [cta] : []} />
    </section>
    <section className="space-y-2"><h2 className="font-semibold">Куда опубликовать</h2>
      {audiences.map(target => <Button key={target.key} fullWidth role="switch"
        aria-checked={targets.includes(target.key)} disabled={!target.available || busy} variant={targets.includes(target.key) ? "soft" : "secondary"}
        className="justify-between !whitespace-normal text-left" onClick={() => {
          setTargets(previous => previous.includes(target.key) ? previous.filter(id => id !== target.key) : [...previous, target.key]);
        }}>{target.title}<span aria-hidden="true">{targets.includes(target.key) ? "✓" :
          target.available ? "+" : target.key === "bot" ? "Нет согласий" : "Не подключён"}</span></Button>)}
      {!!cta && overview?.miniApp === false && targets.some(key => key !== "bot") &&
        <p className="tb-muted text-sm">Для кнопки в канале и группе настройте Main Mini App в BotFather или выберите «Без кнопки».</p>}
    </section>
    <Button fullWidth loading={busy} disabled={invalid} onClick={() => setConfirming(true)}>Опубликовать</Button>
    {productPicker && <Sheet title="TIYIN CATALOG" close={() => setProductPicker(false)}>
      <input type="search" className={field} placeholder="Поиск товара" aria-label="Поиск товара" value={query}
        onChange={event => setQuery(event.target.value)} />
      <Card>{products?.filter(product => product.name.toLowerCase().includes(query.toLowerCase())).map(product =>
        <MenuRow key={product.id} icon={<Package />} title={product.name} description={product.price + " ₸"}
          onClick={() => { setSelected(product.id); setProductPicker(false); }} />)}</Card>
    </Sheet>}
    {confirming && <Sheet title="Подтвердить публикацию" close={() => { if (!busy) setConfirming(false); }} busy={busy}>
      <div className="tb-stack">{error && <p role="alert">{error}</p>}
        <p>{audiences.filter(value => targets.includes(value.key)).map(value => value.title + (value.key === "bot" ? " · " + overview?.audience : "")).join(", ")}</p>
        <Button fullWidth loading={busy} onClick={publish}>Поставить в очередь</Button>
      </div>
    </Sheet>}
  </>;
}
