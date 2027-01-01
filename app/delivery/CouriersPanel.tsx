"use client";

import { useEffect, useRef, useState, type FormEvent, type Dispatch, type SetStateAction } from "react";
import { ArrowLeft, ChevronDown, ChevronRight, Copy, Plus, Send, Settings, ShieldCheck, Wallet } from "lucide-react";
import { Card, MenuRow, Metrics, PrimaryButton } from "@/components/business-ui";
import { BottomSheet } from "@/components/ui/BottomSheet";
import { useScreenPosition } from "@/components/ui/Navigation";
import { formatDate, formatKZT } from "@/lib/format";
import "./couriers.css";

const endpoint = "/api/dashboard/couriers";
const bot = "https://t.me/tiyin_courier";
const transport = { car: "Автомобиль", moto: "Мотоцикл", bicycle: "Велосипед", foot: "Пешком" };
const periods = { today: "Сегодня", "7d": "Неделя", "30d": "Месяц" };
type Period = keyof typeof periods;

export interface CourierRecord {
  id: string;
  name: string;
  phone: string;
  transport_type: keyof typeof transport;
  work_zone: string;
  work_schedule: string;
  payout_per_delivery: number | null;
  max_concurrent_orders: number;
  courier_invite_expires_at: string | null;
  courier_confirmation_pending: boolean;
  courier_verified_at: string | null;
  is_active: boolean;
  is_online: boolean;
  last_lat: number | null;
  last_lng: number | null;
  completed_count: number;
  total_earned: number;
  created_at: string;
}

type Earnings = { id: string | null; name: string; count: number; total: number; archived: boolean };
type Report = { count: number; total: number; couriers: Earnings[]; workingIds: string[] };
type Detail = { id: string; courier_name: string; courier_payout: number | null; delivered_at: string | null;
  created_at: string; order?: { order_code: string } | null };
type Screen = "list" | "profile" | "add" | "edit" | "earnings" | "history" | "access" | "bot";
type AccessAction = "issue_invite" | "revoke_invite" | "reset_binding" | "disable" | "enable" | "archive";
const dangerous: Partial<Record<AccessAction, { label: string; message: string }>> = {
  issue_invite: { label: "Выдать новое приглашение", message: "Предыдущая ссылка и код перестанут действовать." },
  revoke_invite: { label: "Отозвать приглашение", message: "Текущая ссылка и код перестанут действовать." },
  reset_binding: { label: "Сбросить Telegram", message: "Текущая привязка и сеансы курьера будут закрыты." },
  disable: { label: "Отключить доступ", message: "Курьер выйдет со смены и потеряет доступ к кабинету." },
  archive: { label: "Удалить курьера", message: "Курьер исчезнет из команды. История доставок и заработок сохранятся." },
};

function accessState(courier: CourierRecord) {
  const invited = Date.parse(courier.courier_invite_expires_at ?? "") > Date.now();
  const pending = courier.is_active && invited && courier.courier_confirmation_pending;
  return { invited, pending, label: !courier.is_active ? "Доступ отключён" :
    courier.courier_verified_at ? "Подключён" : pending ? "Ожидает подтверждения" :
      invited ? "Приглашение создано" : "Требуется приглашение" };
}

async function courierRequest<T>(token: string, suffix = "", options?: RequestInit): Promise<T> {
  const res = await fetch(endpoint + suffix, { cache: "no-store", ...options,
    headers: { Authorization: `Bearer ${token}`, ...(options?.body ? { "Content-Type": "application/json" } : {}) } });
  const body = await res.json();
  if (!res.ok) throw new Error(body.error || "Действие недоступно");
  return body;
}

function PeriodPicker({ value, onChange }: { value: Period; onChange: (value: Period) => void }) {
  return <label className="ds-period">
    <select aria-label="Период заработка" value={value} onChange={event => onChange(event.target.value as Period)}>
      {Object.entries(periods).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
    </select><ChevronDown size={15} aria-hidden />
  </label>;
}

function Money({ value }: { value?: number }) {
  return <strong className="cp-money">{value === undefined ? "—" : formatKZT(value)}</strong>;
}

function Avatar({ name }: { name: string }) {
  return <span className="cp-avatar" aria-hidden>{Array.from(name)[0]?.toUpperCase() || "?"}</span>;
}

function CourierForm({ courier, defaultPayout, busy, save }: {
  courier?: CourierRecord;
  defaultPayout: number;
  busy: boolean;
  save: (data: Record<string, unknown>) => void;
}) {
  const schedule = courier?.work_schedule || "10:00 – 22:00";
  const times = /^((?:[01]\d|2[0-3]):[0-5]\d)\s*[–—-]\s*((?:[01]\d|2[0-3]):[0-5]\d)$/.exec(schedule);
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    save({
      name: data.get("name"), phone: data.get("phone"), transport_type: data.get("transport"),
      work_zone: data.get("zone"), work_schedule: times ? `${data.get("from")} – ${data.get("to")}` : data.get("schedule"),
      payout_per_delivery: Number(data.get("payout")),
    });
  }
  return <Card><form className="cp-form" onSubmit={submit}>
    <label>Имя<input className="ta-input" name="name" defaultValue={courier?.name} placeholder="Имя курьера" required maxLength={100} /></label>
    <label>Телефон<input className="ta-input" name="phone" type="tel" autoComplete="tel" defaultValue={courier?.phone || "+7"}
      placeholder="+7" required maxLength={32} /></label>
    <label>Транспорт<select className="ta-input" name="transport" defaultValue={courier?.transport_type || "car"}>
      {Object.entries(transport).map(([id, title]) => <option key={id} value={id}>{title}</option>)}
    </select></label>
    <label>Зона доставки<input className="ta-input" name="zone" defaultValue={courier?.work_zone || "Весь город"} maxLength={160} /></label>
    {times ? <fieldset><legend>График работы</legend><div className="cp-times">
      <input className="ta-input" aria-label="Начало смены" name="from" type="time" required defaultValue={times[1]} />
      <input className="ta-input" aria-label="Конец смены" name="to" type="time" required defaultValue={times[2]} />
    </div></fieldset> : <label>График работы<input className="ta-input" name="schedule" defaultValue={schedule} maxLength={160} /></label>}
    <label>Оплата за доставку, ₸<input className="ta-input" name="payout" type="number" inputMode="numeric"
      defaultValue={courier?.payout_per_delivery ?? defaultPayout} min={0} max={2147483647} step={1} required /></label>
    <p className="tb-muted">За каждый успешно доставленный заказ.</p>
    <PrimaryButton type="submit" disabled={busy}>{courier ? "Сохранить" : "Добавить курьера"}</PrimaryButton>
  </form></Card>;
}

function CourierHistory({ token, period, courier }: { token: string; period: Period; courier?: string }) {
  const [rows, setRows] = useState<Detail[]>([]);
  const [offset, setOffset] = useState<number | null>(0);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState(false);
  const inflight = useRef<AbortController | null>(null);
  async function load(next: number) {
    if (inflight.current) return;
    const controller = new AbortController();
    inflight.current = controller;
    setBusy(true);
    setError(false);
    const query = new URLSearchParams({ resource: "courier-history", period, offset: String(next) });
    if (courier) query.set("courier", courier);
    try {
      const result = await courierRequest<{ rows: Detail[]; nextOffset: number | null }>(token, "?" + query, { signal: controller.signal });
      if (controller.signal.aborted) return;
      setRows(previous => next === 0 ? result.rows : [...previous, ...result.rows]);
      setOffset(result.nextOffset);
    } catch { if (!controller.signal.aborted) setError(true); }
    finally {
      if (!controller.signal.aborted) {
        inflight.current = null;
        setBusy(false);
      }
    }
  }
  useEffect(() => {
    if (token) void load(0);
    else setBusy(false);
    return () => { inflight.current?.abort(); inflight.current = null; };
  // The caller remounts the history when its token, period or courier changes.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return <Card>
    <h3>Выполненные доставки</h3>
    {rows.map(row => <div className="cp-history" key={row.id}><div>
      <strong>{row.order?.order_code || "Заказ"}</strong>
      <p className="tb-muted">{row.courier_name || "Курьер"} · {formatDate(row.delivered_at || row.created_at)}</p>
    </div><strong>{formatKZT(row.courier_payout ?? 0)}</strong></div>)}
    {busy && <p role="status" className="tb-muted">Загружаем историю…</p>}
    {error && <p role="alert">Не удалось загрузить историю.</p>}
    {!busy && !error && !rows.length && <p className="tb-muted">За этот период доставок пока нет</p>}
    {!busy && offset !== null && (error || rows.length > 0) &&
      <button type="button" className="cp-action" onClick={() => void load(offset)}>{error ? "Повторить" : "Показать ещё"}</button>}
  </Card>;
}

export function CouriersPanel({ couriers, token, defaultPayout, refreshVersion, changed, links, setLinks, notify }: {
  couriers: CourierRecord[]; token: string; defaultPayout: number; refreshVersion: number;
  changed: (courier?: CourierRecord, archivedId?: string) => void;
  links: Record<string, string>; setLinks: Dispatch<SetStateAction<Record<string, string>>>;
  notify: (message: string) => void;
}) {
  const [screen, setScreen] = useState<Screen>("list");
  const [selected, setSelected] = useState<string>();
  const [historyTarget, setHistoryTarget] = useState<{ id: string; name: string; back: "earnings" | "profile" }>();
  const [period, setPeriod] = useState<Period>("today");
  const [report, setReport] = useState<Report>();
  const [reportError, setReportError] = useState(false);
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const [error, setError] = useState("");
  const [codeSheet, setCodeSheet] = useState(false);
  const [code, setCode] = useState("");
  const codeInput = useRef<HTMLInputElement>(null);
  const [danger, setDanger] = useState<AccessAction>();
  const panelTop = useRef<HTMLDivElement>(null);
  const [scroll, setScroll] = useState(0);
  const target = useScreenPosition(screen);
  const current = couriers.find(courier => courier.id === selected);
  const working = new Set(report?.workingIds);
  const online = couriers.filter(courier => courier.is_active && courier.is_online && courier.courier_verified_at).length;
  const state = current && accessState(current);
  const invitation = current && current.is_active && state?.invited && !current.courier_verified_at ? links[current.id] : "";
  const earn = (id: string | null) => report?.couriers.find(row => row.id === id);
  const count = (id: string) => report ? earn(id)?.count ?? 0 : "—";
  const amount = (id: string) => report ? formatKZT(earn(id)?.total ?? 0) : "—";
  const activeLabel = (courier: CourierRecord) => {
    const access = accessState(courier);
    return access.label !== "Подключён" ? access.label : working.has(courier.id) ? "На доставке" : courier.is_online ? "Свободен" : "Не на смене";
  };

  useEffect(() => {
    if (!token) return;
    const controller = new AbortController();
    let latest = 0;
    const load = async () => {
      const request = ++latest;
      try {
        const result = await courierRequest<Report>(token, `?resource=courier-earnings&period=${period}`, { signal: controller.signal });
        if (!controller.signal.aborted && request === latest) {
          setReport(result);
          setReportError(false);
        }
      } catch {
        if (!controller.signal.aborted && request === latest) setReportError(true);
      }
    };
    void load();
    const interval = window.setInterval(() => { if (document.visibilityState === "visible") void load(); }, 15000);
    return () => { controller.abort(); window.clearInterval(interval); };
  }, [period, token, refreshVersion]);

  function go(next: Screen) {
    if (screen === "list") setScroll(window.scrollY);
    target.current = next === "list" ? scroll : (panelTop.current?.getBoundingClientRect().top ?? 0) + window.scrollY;
    setError("");
    setScreen(next);
  }
  function back() {
    go(screen === "history" ? historyTarget?.back ?? "earnings" : screen === "access" || screen === "edit" ? "profile" : "list");
  }
  function changePeriod(next: Period) {
    if (next === period) return;
    setReport(undefined);
    setReportError(false);
    setPeriod(next);
  }
  function pick(courier: CourierRecord, next: Screen) {
    setSelected(courier.id);
    go(next);
  }
  async function copy(text: string) {
    try { await navigator.clipboard.writeText(text); notify("Ссылка скопирована"); }
    catch { notify("Не удалось скопировать ссылку"); }
  }
  async function run(work: () => Promise<void>) {
    if (lock.current || !token) return;
    lock.current = true;
    setBusy(true);
    setError("");
    try { await work(); }
    catch (failure) { setError(failure instanceof Error ? failure.message : "Не удалось выполнить действие"); }
    finally { lock.current = false; setBusy(false); }
  }
  function keepLink(id: string, url?: string) {
    setLinks(previous => ({ ...previous, [id]: url ?? "" }));
  }
  async function save(data: Record<string, unknown>) {
    const adding = screen === "add";
    if (!adding && !current) return;
    await run(async () => {
      const result = await courierRequest<{ courier: CourierRecord; invitation?: string }>(token, "", {
        method: adding ? "POST" : "PATCH", body: JSON.stringify({ ...data,
          ...(adding ? { action: "create_courier" } : { courierId: current?.id }) }),
      });
      changed(result.courier);
      if (result.invitation) keepLink(result.courier.id, result.invitation);
      setSelected(result.courier.id);
      go(adding ? "access" : "profile");
      notify(adding ? "Курьер добавлен" : "Настройки сохранены");
    });
  }
  async function access(action: AccessAction | "confirm_invite", courier = current) {
    if (!courier) return;
    await run(async () => {
      if (action === "archive") {
        await courierRequest(token, "?courierId=" + encodeURIComponent(courier.id), { method: "DELETE" });
        changed(undefined, courier.id);
        setDanger(undefined);
        keepLink(courier.id);
        go("list");
        notify("Курьер удалён из команды");
        return;
      }
      const result = await courierRequest<{ courier?: CourierRecord; invitation?: string }>(token, "", {
        method: "PATCH", body: JSON.stringify({
          courierId: courier.id,
          ...(action === "enable" || action === "disable" ? { is_active: action === "enable" } :
            { action, ...(action === "confirm_invite" ? { confirmationCode: code } : {}) }),
        }),
      });
      keepLink(courier.id, result.invitation);
      changed(result.courier);
      setDanger(undefined);
      setCodeSheet(false);
      setCode("");
      notify(action === "confirm_invite" ? "Доступ подтверждён" : "Доступ курьера обновлён");
    });
  }
  function confirm(courier: CourierRecord) {
    if (current?.id !== courier.id) setSelected(courier.id);
    setCode("");
    setError("");
    setCodeSheet(true);
  }

  function insertCodeLetter(letter: string) {
    const input = codeInput.current;
    if (!input) return;
    const from = input.selectionStart ?? code.length;
    const to = input.selectionEnd ?? from;
    const next = code.slice(0, from) + letter + code.slice(to);
    if (next.length > 10) return;
    setCode(next);
    input.focus();
    requestAnimationFrame(() => input.setSelectionRange(from + 1, from + 1));
  }

  const periodPicker = <PeriodPicker value={period} onChange={changePeriod} />;
  const reportMessage = reportError ? <p role="alert" className="tb-muted">Не удалось обновить заработок</p>
    : !report && token ? <p role="status" className="tb-muted">Загружаем заработок…</p> : null;
  const headings: Record<Exclude<Screen, "list">, string> = {
    profile: current?.name ?? "Профиль курьера", add: "Добавить курьера", edit: "Настройки курьера",
    earnings: "Заработок курьеров", history: historyTarget?.name ?? "История заработка", access: "Доступ к приложению", bot: "TIYIN Courier",
  };

  return <div ref={panelTop} className="cp-panel">
    {screen !== "list" && <div className="cp-subhead">
      <button type="button" aria-label="Назад в разделе «Курьеры»" onClick={back} disabled={busy}><ArrowLeft size={18} /></button>
      <h2>{headings[screen]}</h2>
    </div>}
    {error && !danger && !codeSheet && <p role="alert" className="cp-error">{error}</p>}

    {screen === "list" && <>
      <Card><div className="ds-between"><h2>Работа курьеров</h2>{periodPicker}</div>
        <p className="tb-muted">Заработано курьерами</p><Money value={report?.total} />
        <Metrics items={[
          { label: "Доставлено", value: report?.count ?? "—" },
          { label: "На смене", value: <span className="ds-green">{online} / {couriers.length}</span> },
          { label: "В работе", value: <span className="ds-blue">{report ? working.size : "—"}</span> },
        ]} />
        {reportMessage}
      </Card>
      <Card><MenuRow icon={<Wallet />} title="Заработок курьеров" description="История и детализация" onClick={() => go("earnings")} /></Card>
      <h2>Мои курьеры · {couriers.length}</h2>
      <div className="cp-add"><MenuRow icon={<Plus />} title="Добавить курьера" onClick={() => go("add")} /></div>
      {!couriers.length && <Card><p className="tb-muted">Курьеров пока нет</p></Card>}
      {couriers.map(courier => <Card key={courier.id}>
        <button type="button" className="cp-card-button" onClick={() => pick(courier, "profile")} aria-label={`Профиль: ${courier.name}`}>
          <span className="cp-person"><Avatar name={courier.name} /><span className="cp-person-name">
            <strong>{courier.name}</strong><span className={accessState(courier).pending ? "ds-amber" : courier.is_online && courier.is_active ? "ds-green" : "tb-muted"}>
              {activeLabel(courier)}
            </span></span><span className="tb-muted cp-transport">{transport[courier.transport_type]}</span><ChevronRight size={16} /></span>
          <span className="cp-card-stats">
            <span><small>Доставок</small><strong>{count(courier.id)}</strong></span>
            <span><small>Заработано</small><strong>{amount(courier.id)}</strong></span>
            <span><small>За заказ</small><strong>{formatKZT(courier.payout_per_delivery ?? defaultPayout)}</strong></span>
          </span>
        </button>
        {accessState(courier).pending && <button type="button" className="cp-action" onClick={() => confirm(courier)}>Подтвердить код</button>}
      </Card>)}
      <Card><MenuRow icon={<Send />} title="TIYIN Courier" description="Приложение для курьеров" onClick={() => go("bot")} /></Card>
    </>}

    {(screen === "add" || (screen === "edit" && current)) && <>
      <CourierForm key={screen + (current?.id ?? "")} courier={screen === "edit" ? current : undefined}
        defaultPayout={defaultPayout} busy={busy || !token} save={data => void save(data)} />
      {screen === "edit" && <Card><button type="button" className="cp-action cp-danger" disabled={busy}
        onClick={() => { setError(""); setDanger("archive"); }}>Удалить курьера</button></Card>}
    </>}

    {screen === "profile" && current && <>
      <Card><div className="cp-person"><Avatar name={current.name} /><span className="tb-muted">
        {activeLabel(current)} · {transport[current.transport_type]}
      </span></div>
        <div className="ds-between"><span className="tb-muted">Заработано</span>{periodPicker}</div>
        <Money value={report ? earn(current.id)?.total ?? 0 : undefined} />
        <Metrics items={[
          { label: "Доставлено", value: count(current.id) },
          { label: "За доставку", value: formatKZT(current.payout_per_delivery ?? defaultPayout) },
        ]} />{reportMessage}
      </Card>
      <Card>
        <MenuRow icon={<Settings />} title="Настройки курьера" onClick={() => go("edit")} />
        <MenuRow icon={<Wallet />} title="История заработка" onClick={() => {
          setHistoryTarget({ id: current.id, name: current.name, back: "profile" }); go("history");
        }} />
        <MenuRow icon={<ShieldCheck />} title="Доступ к приложению" description={state?.label} onClick={() => go("access")} />
      </Card>
      {state?.pending && <PrimaryButton onClick={() => confirm(current)}>Подтвердить код</PrimaryButton>}
    </>}

    {(screen === "earnings" || screen === "history") && <>
      <Card><div className="ds-between"><span className="tb-muted">Заработано</span>{periodPicker}</div>
        <Money value={screen === "earnings" ? report?.total : report ? earn(historyTarget?.id === "unassigned" ? null : historyTarget?.id ?? null)?.total ?? 0 : undefined} />
        <p className="tb-muted">Доставлено · {screen === "earnings" ? report?.count ?? "—" :
          report ? earn(historyTarget?.id === "unassigned" ? null : historyTarget?.id ?? null)?.count ?? 0 : "—"}</p>{reportMessage}
      </Card>
      {screen === "earnings" && Boolean(report?.couriers.length) && <Card>
        <h3>По курьерам</h3>
        {report?.couriers.map(row => <MenuRow key={row.id ?? "unassigned"} icon={<Avatar name={row.name} />}
          title={row.name} description={`${row.archived ? "Архив · " : ""}${row.count} дост. · ${formatKZT(row.total)}`}
          onClick={() => { setHistoryTarget({ id: row.id ?? "unassigned", name: row.name, back: "earnings" }); go("history"); }} />)}
      </Card>}
      <CourierHistory key={`${period}:${screen}:${historyTarget?.id ?? ""}:${Boolean(token)}`} token={token}
        period={period} courier={screen === "history" ? historyTarget?.id : undefined} />
    </>}

    {screen === "access" && current && <Card>
      <h3>{current.name}</h3>
      <p className="tb-muted">{state?.label}</p>
      <div className="cp-actions">
        {state?.pending && <PrimaryButton disabled={busy} onClick={() => confirm(current)}>Подтвердить код</PrimaryButton>}
        {invitation && <div className="cp-invite">
          <h3>Персональное приглашение</h3><p className="tb-muted">Отправьте ссылку только этому курьеру.</p>
          <input className="ta-input" value={invitation} aria-label="Персональная ссылка" readOnly onFocus={event => event.target.select()} />
          <div className="cp-actions">
            <button className="cp-action" type="button" onClick={() => void copy(invitation)}><Copy size={15} />Скопировать ссылку</button>
            <a className="cp-action" href={`https://wa.me/${current.phone.replace(/\D/g, "")}?text=${encodeURIComponent(invitation)}`} target="_blank" rel="noreferrer">WhatsApp</a>
            <a className="cp-action" href={`https://t.me/share/url?url=${encodeURIComponent(invitation)}`} target="_blank" rel="noreferrer">Telegram</a>
          </div>
        </div>}
        {current.is_active && !current.courier_verified_at && <button className="cp-action" type="button" disabled={busy}
          onClick={() => { setError(""); if (state?.invited) setDanger("issue_invite"); else void access("issue_invite"); }}>{state?.invited ? "Выдать новое приглашение" : "Выдать приглашение"}</button>}
        {state?.invited && <button className="cp-action" type="button" disabled={busy}
          onClick={() => { setError(""); setDanger("revoke_invite"); }}>Отозвать приглашение</button>}
        {current.courier_verified_at && <button className="cp-action" type="button" disabled={busy}
          onClick={() => { setError(""); setDanger("reset_binding"); }}>Сбросить Telegram</button>}
        <button type="button" className={`cp-action${current.is_active ? " cp-danger" : ""}`} disabled={busy}
          onClick={() => { setError(""); if (current.is_active) setDanger("disable"); else void access("enable"); }}>
          {current.is_active ? "Отключить доступ" : "Включить доступ"}
        </button>
      </div>
    </Card>}

    {screen === "bot" && <Card><h3>@tiyin_courier</h3><p className="tb-muted">Заказы, навигация, смена и заработок.</p>
      <div className="cp-actions">
        <a href={bot} target="_blank" rel="noreferrer" className="cp-action">Открыть Telegram</a>
        <button className="cp-action" type="button" onClick={() => void copy(bot)}><Copy size={15} />Скопировать ссылку на бота</button>
        <a className="cp-action" href="https://tiyin.kz/courier" target="_blank" rel="noreferrer">Открыть кабинет курьера</a>
      </div><p className="tb-muted">Для нового курьера отправьте персональное приглашение.</p>
    </Card>}

    <BottomSheet open={codeSheet && Boolean(current)} title="Подтверждение курьера" subtitle={current?.name}
      canDismiss={() => !lock.current} onClose={() => { setCodeSheet(false); setCode(""); setError(""); }}>
      <form className="cp-form" onSubmit={event => { event.preventDefault(); void access("confirm_invite"); }}>
        <p>Введите код, лично полученный от курьера по известному вам номеру.</p>
        <label>Код из Telegram<input ref={codeInput} className="ta-input" autoComplete="one-time-code" inputMode="numeric" autoCapitalize="none"
          spellCheck={false} minLength={10} maxLength={10} pattern="[0-9a-fA-F]{10}" required
          value={code} onChange={event => setCode(event.target.value.replace(/[^0-9a-f]/gi, "").toLowerCase())} disabled={busy} /></label>
        <div className="cp-code-letters" role="group" aria-label="Буквы кода">
          {["a", "b", "c", "d", "e", "f"].map(letter => <button key={letter} type="button"
            className="cp-action" disabled={busy} onPointerDown={event => event.preventDefault()}
            onClick={() => insertCodeLetter(letter)}>{letter.toUpperCase()}</button>)}
        </div>
        {error && <p className="cp-error" role="alert">{error}</p>}
        <PrimaryButton type="submit" disabled={busy || !/^[0-9a-f]{10}$/i.test(code)}>Подтвердить код</PrimaryButton>
      </form>
    </BottomSheet>
    <BottomSheet open={Boolean(danger && current)} title={danger && dangerous[danger]?.label}
      canDismiss={() => !lock.current} onClose={() => { setDanger(undefined); setError(""); }}>
      <div className="cp-form">
        <p>{danger && dangerous[danger]?.message}</p>
        {error && <p className="cp-error" role="alert">{error}</p>}
        <button type="button" className="cp-action cp-danger" disabled={busy}
          onClick={() => { if (danger) void access(danger); }}>{danger && dangerous[danger]?.label}</button>
      </div>
    </BottomSheet>
  </div>;
}
