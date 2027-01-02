"use client";

import { Bell, Bot, ExternalLink, ImagePlus, LayoutGrid, Megaphone, Send, Settings2 } from "lucide-react";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Card } from "@/components/business-ui";
import { Button } from "@/components/ui/Button";
import { Sheet } from "@/components/ui/Sheet";
import { getSupabaseClient } from "@/lib/supabaseClient";
import { renderTelegramTemplate, telegramEvents,
  type TelegramEvent, type TelegramPost, type TelegramTemplates } from "@/lib/shopTelegram";

type Access = { businessId: string; appId: string; botId: string };
type Profile = { name: string; description: string; shortDescription: string; menuLabel: string; hasPhoto: boolean };
type Campaign = {
  id: string; kind: "product" | "publication"; scheduled_at: string; expanded: boolean; cancelled: boolean;
  counts: Record<string, number>; payload: { post: TelegramPost; item?: { name: string } };
};
type Overview = {
  username: string; shop: string; audience: number; reachable: number; campaigns: Campaign[];
  settings: { enabled: boolean; welcome: TelegramPost; notifications: TelegramTemplates } | null;
};
type Product = { id: string; name: string; price: number; description?: string; image_url?: string };
type Tab = "profile" | "welcome" | "notifications" | "campaigns" | "commands" | "settings";
const defaultCommands = { start: "Открыть магазин", subscribe: "Подписаться на новости", unsubscribe: "Отписаться от новостей" };

const sections = [
  ["profile", "Оформление", ImagePlus], ["welcome", "Приветствие", Send],
  ["commands", "Команды", LayoutGrid], ["notifications", "Уведомления", Bell],
  ["settings", "Настройки", Settings2], ["campaigns", "Рассылки", Megaphone],
] as const;
const inputClass = "w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm focus-visible:ring-2";
const sample = { номер: "TEST-1048", имя: "Алина", сумма: "8 500", статус: "Принят", бонусы: "85" };

function Field({ title, children }: { title: string; children: ReactNode }) {
  return <label className="block space-y-1"><span className="block text-sm font-semibold">{title}</span>{children}</label>;
}

export function TelegramPostPreview({ post, buttons, item, media }: { post: TelegramPost; buttons: string[]; item?: Product; media?: string }) {
  return <div className="rounded-2xl bg-tiyin-bg p-3 space-y-2" aria-label="Предварительный просмотр Telegram">
    <div className="rounded-2xl rounded-tl-sm bg-white p-3 text-sm">
      {media && (post.media?.kind === "video" ? <video src={media} controls className="max-h-44 rounded-xl" /> :
        <img src={media} alt="" className="max-h-44 rounded-xl object-cover" />)}
      {!media && post.media && <span className="mb-2 block tb-muted">{post.media.kind === "video" ? "Видео" : "Фото"}</span>}
      {item?.image_url && <img src={item.image_url} alt="" className="max-h-44 rounded-xl object-cover" />}
      {item && <><strong>{item.name} · {item.price} ₸</strong><p>{item.description}</p></>}
      <p className="whitespace-pre-wrap break-words">{post.text.split(/(\*\*[^*\n]+\*\*|__[^_\n]+__)/g).map((part, i) =>
        post.format === "basic" && part.startsWith("**") && part.endsWith("**") && part.length > 4
          ? <strong key={i}>{part.slice(2, -2)}</strong>
          : post.format === "basic" && part.startsWith("__") && part.endsWith("__") && part.length > 4
            ? <em key={i}>{part.slice(2, -2)}</em> : part)}</p>
    </div>
    {buttons.map((label, index) => <div className="rounded-xl bg-white p-2 text-center text-sm font-medium text-tiyin-blue" key={index}>{label}</div>)}
  </div>;
}

function PostForm({ post, onChange, busy, upload, links = false }: {
  post: TelegramPost; onChange: (post: TelegramPost) => void; busy: boolean; upload: (file: File) => void; links?: boolean;
}) {
  return <>
    <Field title="Текст">
      <textarea className={inputClass} rows={4} maxLength={post.media ? 800 : 3800}
        value={post.text} onChange={e => onChange({ ...post, text: e.target.value })} />
    </Field>
    <Field title="Форматирование">
      <select className={inputClass} value={post.format || "plain"} onChange={e => onChange({ ...post,
        format: e.target.value === "basic" ? "basic" : "plain" })}>
        <option value="plain">Обычный текст</option><option value="basic">Жирный и курсив</option>
      </select>
    </Field>
    {post.format === "basic" && <p className="tb-muted text-sm">Выделите **жирный** или __курсив__.</p>}
    <Field title="Фото или видео (до 12 МБ)">
      <input type="file" accept="image/jpeg,image/png,image/webp,video/mp4" disabled={busy}
        onChange={e => { const file = e.target.files?.[0]; if (file) upload(file); e.target.value = ""; }} />
    </Field>
    {post.media && <Button variant="secondary" size="sm" onClick={() => onChange({ ...post, media: undefined })}>Удалить медиа</Button>}
    {links && <>
      {(post.buttons ?? []).map((button, index) => <div className="space-y-2" key={index}>
        <Field title={"Кнопка " + (index + 1)}><input className={inputClass} value={button.text} maxLength={48}
          onChange={e => onChange({ ...post, buttons: post.buttons?.map((b, i) => i === index ? { ...b, text: e.target.value } : b) })} /></Field>
        <Field title="HTTPS-ссылка"><input className={inputClass} type="url" value={button.url}
          onChange={e => onChange({ ...post, buttons: post.buttons?.map((b, i) => i === index ? { ...b, url: e.target.value } : b) })} /></Field>
        <Button variant="ghost" size="sm" onClick={() => onChange({ ...post, buttons: post.buttons?.filter((_, i) => i !== index) })}>Удалить кнопку</Button>
      </div>)}
      {(post.buttons?.length ?? 0) < 3 && <Button size="sm" variant="secondary"
        onClick={() => onChange({ ...post, buttons: [...(post.buttons ?? []), { text: "", url: "" }] })}>Добавить ссылку</Button>}
    </>}
  </>;
}

export function TelegramBotManagement(access: Access & { initialTab?: "notifications" | "campaigns"; close: () => void }) {
  const { businessId, appId, botId } = access;
  const [overview, setOverview] = useState<Overview | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [avatar, setAvatar] = useState("");
  const [tab, setTab] = useState<Tab | null>(access.initialTab ?? null);
  const [welcome, setWelcome] = useState<TelegramPost>({ text: "" });
  const [templates, setTemplates] = useState<TelegramTemplates>({});
  const [event, setEvent] = useState<TelegramEvent>("placed");
  const [campaign, setCampaign] = useState(false);
  const [kind, setKind] = useState<"product" | "publication">("product");
  const [products, setProducts] = useState<Product[]>([]);
  const [productId, setProduct] = useState("");
  const [post, setPost] = useState<TelegramPost>({ text: "" });
  const [scheduled, setScheduled] = useState("");
  const [mediaPreview, setMediaPreview] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [operationId, setOperationId] = useState("");
  const [miniApp, setMiniApp] = useState<boolean | null>(null);
  const [labels, setLabels] = useState(defaultCommands);
  const [pause, setPause] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const current = products.find(product => product.id === productId);
  const template = templates[event] || { enabled: false, text: telegramEvents[event][1] };
  const active = overview?.settings?.enabled !== false;

  const request = useCallback(async (action?: string, body?: Record<string, unknown> | FormData, blob = false) => {
    const { data: { session } } = await getSupabaseClient().auth.getSession();
    if (!session) throw new Error("Войдите в кабинет бизнеса.");
    const query = new URLSearchParams({ businessId, appId, botId, ...(action ? { action } : {}) });
    const headers: Record<string, string> = { authorization: "Bearer " + session.access_token };
    let payload: BodyInit | undefined;
    if (body instanceof FormData) {
      for (const [key, value] of query) body.set(key, value);
      payload = body;
    } else if (body) {
      headers["content-type"] = "application/json";
      payload = JSON.stringify({ ...body, businessId, appId, botId, action });
    }
    const response = await fetch("/api/telegram/managed/settings?" + query, {
      method: body ? "POST" : "GET", headers, body: payload, cache: "no-store",
    });
    if (blob && response.ok) return response.blob();
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error || "Не удалось загрузить настройки бота.");
    return result;
  }, [businessId, appId, botId]);

  const loadProfile = useCallback(async () => {
    const result: Profile = await request("profile");
    setProfile(result);
  }, [request]);

  const load = useCallback(async (initial = false) => {
    const data: Overview = await request();
    setOverview(data);
    if (initial) {
      setWelcome(data.settings?.welcome?.text ? data.settings.welcome : { text: "Добро пожаловать в «" + data.shop + "»!" });
      setTemplates(data.settings?.notifications || {});
    }
  }, [request]);

  useEffect(() => {
    void load(true).catch(e => setError(e.message));
    void loadProfile().catch(() => {});
  }, [load, loadProfile]);

  useEffect(() => {
    if (!profile?.hasPhoto) return;
    let alive = true;
    let objectUrl = "";
    void request("avatar", undefined, true).then(blob => {
      if (alive) { objectUrl = URL.createObjectURL(blob); setAvatar(objectUrl); }
    }).catch(() => {});
    return () => { alive = false; if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [profile, request]);

  useEffect(() => () => { if (mediaPreview) URL.revokeObjectURL(mediaPreview); }, [mediaPreview]);

  async function run(operation: () => Promise<unknown>, success = "") {
    if (busy) return;
    setBusy(true);
    setError("");
    setMessage("");
    try { await operation(); setMessage(success); }
    catch (e) { setError(e instanceof Error ? e.message : "Не удалось выполнить действие."); }
    finally { setBusy(false); }
  }

  const saveWelcome = () => request("welcome", { post: welcome });
  const saveTemplates = () => request("notifications", { templates });
  function editor(next: Tab) {
    setTab(next); setError(""); setMessage(""); setMediaPreview("");
    if (next === "profile") void run(loadProfile);
    if (next === "settings") void run(async () => {
      const data = await request("workspace-overview");
      setMiniApp(data.miniApp);
    });
    if (next === "commands") void run(async () => {
      const result = await request("commands");
      setLabels(Object.fromEntries(Object.entries(defaultCommands).map(([command, label]) =>
        [command, result.commands.find((item: { command: string }) => item.command === command)?.description || label])) as typeof defaultCommands);
    });
  }
  function upload(file: File, forWelcome: boolean) {
    void run(async () => {
      const form = new FormData(); form.set("file", file);
      const result = await request("upload", form);
      (forWelcome ? setWelcome : setPost)(previous => ({ ...previous, media: result.media }));
      setMediaPreview(URL.createObjectURL(file));
    });
  }

  function createCampaign() {
    setCampaign(true); setPost({ text: "" }); setProduct(""); setScheduled(""); setConfirmed(false);
    setOperationId(crypto.randomUUID()); setMediaPreview("");
    void run(async () => { const result = await request("products"); setProducts(result.products); });
  }
  const campaignPayload = () => ({ kind, post, productId, scheduledAt: scheduled ? new Date(scheduled).toISOString() : null,
    operationId, confirmed });

  return <>
        {overview && !access.initialTab && <>
          <div className="tb-stack items-center text-center">
            {avatar ? <img src={avatar} alt="" className="size-14 rounded-xl object-cover" /> :
              <span className="tb-icon"><Bot size={24} /></span>}
            <div><h2 className="text-lg font-semibold">{profile?.name || overview.shop}</h2>
              <p className="tb-muted">@{overview.username}</p></div>
          </div>
          <div className="grid grid-cols-3 gap-2" role="group" aria-label="Управление ботом">
            {sections.filter(([id]) => id !== "campaigns").map(([id, title, Icon]) =>
              <Button key={id} variant="secondary" className="!h-auto min-h-16 flex-col !gap-1 !rounded-xl px-1 !whitespace-normal"
                leftIcon={<Icon size={21} className="text-tiyin-blue" />} onClick={() => editor(id)}>{title}</Button>)}
            <a href={"https://t.me/" + overview.username} target="_blank" rel="noreferrer"
              className="flex min-h-16 flex-col items-center justify-center gap-1 rounded-xl bg-tiyin-bg text-sm font-semibold">
              <ExternalLink size={21} className="text-tiyin-blue" aria-hidden />Открыть бот
            </a>
          </div>
        </>}
        {!tab && error && <p role="alert">{error}</p>}
        {!overview && !error && <p role="status">Загружаем настройки…</p>}
        {pause && <Sheet title="Приостановить сообщения" close={() => setPause(false)} busy={busy}>
          <div className="p-4 tb-stack"><p>Ожидающие рассылки и сообщения будут отменены.</p>
            <Button loading={busy} onClick={() => void run(async () => {
              await request("disable", {}); await load(); setPause(false);
            })}>Приостановить</Button></div>
        </Sheet>}
        {tab && <Sheet title={sections.find(([id]) => id === tab)?.[1] || "Настройки"} mode="full" busy={busy} close={() => { if (access.initialTab) access.close(); else setTab(null); setCampaign(false); }}>
          <div className="tb-stack mx-auto w-full max-w-xl p-4">
            {error && <p role="alert">{error}</p>}
            {message && <p role="status">{message}</p>}
            {tab === "commands" && <>
              {Object.entries(labels).map(([command, description]) => <Field key={command} title={"/" + command}>
                <input className={inputClass} value={description} maxLength={128}
                  onChange={event => setLabels({ ...labels, [command]: event.target.value })} />
              </Field>)}
              <Button loading={busy} onClick={() => void run(() => request("commands", { labels }), "Команды сохранены в Telegram.")}>Сохранить</Button>
            </>}
            {tab === "settings" && overview && <>
              <p>{active ? "Сообщения включены" : "Сообщения приостановлены"}</p>
              <p>{miniApp === true ? "Main Mini App подключено" : miniApp === false ?
                "Настройте Main Mini App в BotFather" : "Статус Main Mini App не подтверждён"}</p>
              <p>Доступно личных чатов: {overview.reachable}</p>
              <Button variant="secondary" disabled={busy} onClick={() => active ? setPause(true) :
                void run(async () => { await request("enable", {}); await load(); }, "Сообщения включены.")}>
                {active ? "Приостановить сообщения" : "Включить сообщения"}
              </Button>
            </>}
            {tab === "profile" && profile && <>
              <Field title="Название"><input className={inputClass} value={profile.name} maxLength={64} onChange={e => setProfile({ ...profile, name: e.target.value })} /></Field>
              <Field title="Краткое описание"><textarea className={inputClass} value={profile.shortDescription} maxLength={120} onChange={e => setProfile({ ...profile, shortDescription: e.target.value })} /></Field>
              <Field title="Полное описание"><textarea className={inputClass} rows={4} value={profile.description} maxLength={512} onChange={e => setProfile({ ...profile, description: e.target.value })} /></Field>
              <Field title="Название кнопки"><input className={inputClass} value={profile.menuLabel} maxLength={48} onChange={e => setProfile({ ...profile, menuLabel: e.target.value })} /></Field>
              <Field title="Фото профиля"><input type="file" accept="image/jpeg,image/png,image/webp" disabled={busy} onChange={e => {
                const file = e.target.files?.[0]; e.target.value = "";
                if (file) void run(async () => { const form = new FormData(); form.set("file", file); await request("avatar", form);
                  setProfile(previous => previous && ({ ...previous, hasPhoto: true }));
                }, "Telegram подтвердил изменение фотографии.");
              }} /></Field>
              <Button loading={busy} onClick={() => void run(async () => { await request("profile", profile); await loadProfile(); }, "Telegram подтвердил изменения.")}>Сохранить</Button>
            </>}
            {tab === "profile" && !profile && !error && <p role="status">Загружаем оформление Telegram…</p>}
            {tab === "welcome" && <>
              <PostForm post={welcome} onChange={setWelcome} busy={busy} upload={file => upload(file, true)} />
              <label><input type="checkbox" checked={welcome.contact ?? false} onChange={e => setWelcome({ ...welcome, contact: e.target.checked })} /> Кнопка «Связаться с нами»</label>
              <label><input type="checkbox" checked={welcome.bonus ?? false} onChange={e => setWelcome({ ...welcome, bonus: e.target.checked })} /> Кнопка «Мои бонусы»</label>
              <TelegramPostPreview post={welcome} media={mediaPreview} buttons={[profile?.menuLabel || "Открыть магазин",
                ...(welcome.contact ? ["Связаться с нами"] : []), ...(welcome.bonus ? ["Мои бонусы"] : [])]} />
              <Button loading={busy} onClick={() => void run(saveWelcome, "Приветствие сохранено.")}>Сохранить</Button>
              <Button variant="secondary" disabled={busy} onClick={() => void run(async () => {
                await request("test", { mode: "welcome", post: welcome });
              }, "Тест поставлен в очередь.")}>Отправить себе</Button>
            </>}
            {tab === "notifications" && <>
              <Field title="Событие"><select className={inputClass} value={event} onChange={e => setEvent(e.target.value as TelegramEvent)}>
                {(Object.keys(telegramEvents) as TelegramEvent[]).map(key => <option key={key} value={key}>{telegramEvents[key][0]}</option>)}
              </select></Field>
              <label><input type="checkbox" checked={template.enabled} onChange={e => setTemplates({ ...templates, [event]: { ...template, enabled: e.target.checked } })} /> Отправлять покупателям</label>
              {["preparing", "ready"].includes(event) && <p className="tb-muted">Событие отмечается в карточке заказа во «Входящих».</p>}
              <Field title="Текст уведомления"><textarea className={inputClass} rows={5} maxLength={2800}
                value={template.text} onChange={e => setTemplates({ ...templates, [event]: { ...template, text: e.target.value } })} /></Field>
              <p className="tb-muted text-sm">Поля: {"{номер}, {имя}, {сумма}, {статус}, {бонусы}"}</p>
              <Button size="sm" variant="ghost" onClick={() => setTemplates({ ...templates, [event]: { ...template, text: telegramEvents[event][1] } })}>Восстановить шаблон</Button>
              <TelegramPostPreview post={{ text: renderTelegramTemplate(template.text, sample) }} buttons={[]} />
              <Button loading={busy} onClick={() => void run(saveTemplates, "Шаблоны сохранены.")}>Сохранить</Button>
              <Button variant="secondary" disabled={busy} onClick={() => void run(async () => {
                await request("test", { mode: "notification", event, text: template.text });
              }, "Тест поставлен в очередь.")}>Отправить себе</Button>
            </>}
            {tab === "campaigns" && overview && (campaign ? <>
              <Field title="Тип публикации"><select className={inputClass} value={kind}
                onChange={e => { setKind(e.target.value === "product" ? "product" : "publication"); setConfirmed(false); }}>
                <option value="product">Товар</option><option value="publication">Публикация</option>
              </select></Field>
              {kind === "product" ? <>
                <Field title="Опубликованный товар"><select className={inputClass} value={productId} onChange={e => setProduct(e.target.value)}>
                  <option value="">Выберите товар</option>
                  {products.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
                </select></Field>
                <Field title="Рекламный текст"><textarea className={inputClass} value={post.text} maxLength={360}
                  onChange={e => setPost({ text: e.target.value })} /></Field>
              </> : <PostForm post={post} onChange={setPost} upload={file => upload(file, false)} busy={busy} links />}
              <TelegramPostPreview post={post} item={kind === "product" ? current : undefined} media={kind === "publication" ? mediaPreview : undefined}
                buttons={kind === "product" ? ["Посмотреть товар"] : (post.buttons ?? []).map(button => button.text)} />
              <Field title="Запланировать отправку"><input className={inputClass} type="datetime-local" value={scheduled}
                onChange={e => { setScheduled(e.target.value); setConfirmed(false); }} /></Field>
              <p>Доступных подписчиков: {overview.audience}</p>
              <label><input type="checkbox" checked={confirmed} disabled={!overview.audience}
                onChange={e => setConfirmed(e.target.checked)} /> Подтверждаю массовую рассылку</label>
              <Button loading={busy} disabled={!confirmed} onClick={() => void run(async () => {
                await request("campaign", campaignPayload()); setCampaign(false); await load();
              }, "Рассылка поставлена в очередь.")}>{scheduled ? "Запланировать" : "Отправить сейчас"}</Button>
              <Button variant="secondary" disabled={busy}
                onClick={() => void run(() => request("test", campaignPayload()), "Тест поставлен в очередь.")}>Отправить себе</Button>
              <Button variant="ghost" disabled={busy} onClick={() => setCampaign(false)}>К истории</Button>
            </> : <>
              <p>Доступных подписчиков: {overview.audience}</p>
              <Button disabled={!active || busy} onClick={createCampaign}>Создать</Button>
              <Button variant="secondary" disabled={busy} onClick={() => void run(() => load())}>Обновить историю</Button>
              {overview.campaigns.map(row => <Card key={row.id}><div className="space-y-2 p-3">
                <strong>{row.payload.item?.name || row.payload.post?.text?.slice(0, 72)}</strong>
                <p>{new Date(row.scheduled_at).toLocaleString("ru-RU")}{row.cancelled && " · Остановлена"}</p>
                <p className="tb-muted">Отправлено: {row.counts.sent || 0} · В очереди: {(row.counts.queued || 0) + (row.counts.sending || 0)}
                  {" · Ошибки: "}{row.counts.failed || 0}{" · Не подтверждено: "}{row.counts.uncertain || 0}</p>
              </div></Card>)}
            </>)}
          </div>
        </Sheet>}
  </>;
}
