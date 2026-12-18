import { useState, useMemo, useEffect } from "react";
import {
  History,
  FilePlus2,
  Receipt,
  Store,
  ChevronRight,
  WalletCards,
} from "lucide-react";
import { Sheet } from "@/components/ui/Sheet";
import { feedback } from "@/components/ui/interaction";
import { formatKZT } from "@/lib/format";
import { providers, status, type SettingsState } from "./PayOverview";
import { summarize, zone, type Entry } from "./finance";
import "./finance.css";

type Bank = keyof typeof providers;
function BankMark({ bank }: { bank: Bank }) {
  return (
    <span className={"bank " + bank} aria-hidden>
      <svg viewBox="0 0 40 40" width="36" height="36" fill="currentColor">
        {bank === "kaspi" ? (
          <g>
            <circle cx="13" cy="9" r="4" />
            <circle cx="26" cy="15" r="3.2" />
            <path d="M7 17Q7 12 13 14L19 18 29 8 31 10 21 23 18 24 17 35H13L12 24 10 35H6Z" />
            <path d="M20 23L26 19 34 17 35 20 30 23 32 34H28L26 27 25 34H22Z" />
          </g>
        ) : bank === "halyk" ? (
          <g transform="rotate(-35 20 20)">
            <path d="M5 9H35L29 15H19L13 21H5ZM35 31H5L11 25H21L27 19H35Z" />
            <path d="M20 17H26L20 23H14Z" />
          </g>
        ) : (
          <path d="M5 5Q20 2 35 5V17Q35 29 20 37L17 35V23H26V18H17V13H28V8H11V30Q5 25 5 17Z" />
        )}
      </svg>
    </span>
  );
}
const banks = Object.keys(providers) as Bank[];
const date = (t: number, clock = false) =>
  new Date(t + zone).toLocaleString("ru-RU", {
    timeZone: "UTC",
    day: "2-digit",
    month: "short",
    ...(clock ? { hour: "2-digit", minute: "2-digit" } : { year: "numeric" }),
  });
export function Change({ value }: { value: number | null }) {
  return value === null ? (
    <small>Нет данных для сравнения</small>
  ) : (
    <small style={{ color: value >= 0 ? "#098867" : "#de534a" }}>
      {value > 0 ? "↑ " : value < 0 ? "↓ " : ""}
      {Math.abs(value).toLocaleString("ru", { maximumFractionDigits: 1 })}%
    </small>
  );
}
export function Chart({
  bins,
  days,
}: {
  bins: ReturnType<typeof summarize>["bins"];
  days: number;
}) {
  const [index, pick] = useState<number | null>(null);
  const peak = Math.max(...bins.map((b) => b.amount), 1);
  const points = bins.map((b, i) => [
    bins.length === 1 ? 160 : 4 + (i * 312) / (bins.length - 1),
    108 - (b.amount * 95) / peak,
  ]);
  const line = points.map((p) => p.join(",")).join(" ");
  const x = index === null ? 0 : points[index][0];
  const label = (i: number) => date(bins[i].time, days === 1);
  return (
    <div className="fin-chart">
      <div aria-live="polite">
        {index === null
          ? "Пик · " + formatKZT(peak)
          : label(index) + " · " + formatKZT(bins[index].amount)}
      </div>
      <svg viewBox="0 0 320 114" preserveAspectRatio="none" aria-hidden>
        <defs>
          <linearGradient id="income" x2="0" y2="1">
            <stop stopColor="currentColor" stopOpacity=".24" />
            <stop offset="1" stopColor="currentColor" stopOpacity=".01" />
          </linearGradient>
        </defs>
        <path
          d="M4 13H316M4 60H316M4 108H316"
          stroke="currentColor"
          opacity=".16"
          strokeDasharray="3 3"
        />
        <polygon points={"4,108 " + line + " 316,108"} fill="url(#income)" />
        <polyline
          points={line}
          fill="none"
          stroke="currentColor"
          strokeWidth="2.4"
          strokeLinejoin="round"
          vectorEffect="non-scaling-stroke"
        />
        {index !== null && (
          <path d={"M" + x + " 0V110"} stroke="currentColor" />
        )}
        {(index !== null || bins.length === 1) && (
          <circle
            cx={index === null ? 160 : x}
            cy={108 - (bins[index ?? 0].amount * 95) / peak}
            r="4"
            fill="currentColor"
          />
        )}
      </svg>
      <input
        type="range"
        aria-label="Поступления по времени"
        aria-valuetext={
          index === null
            ? "Выберите дату"
            : label(index) + " " + formatKZT(bins[index].amount)
        }
        min={0}
        max={bins.length - 1}
        value={index ?? 0}
        onPointerDown={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          pick(
            Math.round(((bins.length - 1) * (e.clientX - r.left)) / r.width),
          );
        }}
        onChange={(e) => pick(+e.target.value)}
      />
      <div className="flex justify-between">
        <span>{label(0)}</span>
        {bins.length > 1 && <span>{label(bins.length - 1)}</span>}
      </div>
    </div>
  );
}
export function Finance({
  entries,
  settings,
  labels,
  history,
  error,
  create,
  open,
  active,
}: {
  entries: Entry[];
  settings: SettingsState;
  labels: Record<string, { label: string }>;
  history: boolean;
  error: boolean;
  create: () => void;
  open: (target: Bank | "invoice" | "history") => void;
  active: boolean;
}) {
  const [days, period] = useState(30),
    [source, setSource] = useState(""),
    [method, setMethod] = useState(""),
    [detail, show] = useState<string>();
  const [now, tick] = useState(Date.now);
  useEffect(() => {
    if (!active) return;
    tick(Date.now());
    const timer = setInterval(() => tick(Date.now()), 60000);
    return () => clearInterval(timer);
  }, [active, entries]);
  useEffect(() => {
    if (!history) show(undefined);
  }, [history]);
  const sources = [...new Set(entries.map((e) => e.source))];
  const methods = [
    ...new Set([
      ...entries.map((e) => e.method),
      ...(typeof settings === "object"
        ? [
            ...(settings.kaspi_pay_link?.trim() ? ["Kaspi"] : []),
            ...(settings.halyk_api_enabled ? ["Halyk ePay"] : []),
            ...(settings.freedom_api_enabled ? ["FreedomPay"] : []),
          ]
        : []),
    ]),
  ];
  const name = (s: string) =>
    labels[s]?.label || (s === "unknown" ? "Без источника" : s);
  const data = useMemo(
    () => summarize(entries, days, now, source, method),
    [entries, days, now, source, method],
  );
  const chosen = data.rows.find((e) => e.id === detail);
  if (!active) return null;
  return (
    <div className="finance tb-stack">
      <h1>{history ? "История платежей" : "Финансы"}</h1>
      <section className="tb-card">
        <div className="fin-filters">
          <select
            aria-label="Источник"
            value={source}
            onChange={(e) => setSource(e.target.value)}
          >
            <option value="">Все источники</option>
            {sources.map((s) => (
              <option key={s} value={s}>
                {name(s)}
              </option>
            ))}
          </select>
          <select
            aria-label="Способ оплаты"
            value={method}
            onChange={(e) => setMethod(e.target.value)}
          >
            <option value="">Все способы</option>
            {methods.map((m) => (
              <option key={m}>{m}</option>
            ))}
          </select>
        </div>
        {error ? (
          <p role="alert">Не удалось загрузить оплаты</p>
        ) : (
          <>
            <div>
              <span className="tb-muted">Подтверждённые оплаты</span>
              <div
                key={days + source + method}
                className="tb-amount ui-screen"
                aria-live="polite"
              >
                {formatKZT(data.total)}
              </div>
              <Change value={data.change} />{" "}
              <small>· к предыдущему периоду</small>
            </div>
            {!history &&
              (data.rows.length ? (
                <Chart
                  key={JSON.stringify([
                    days,
                    source,
                    method,
                    data.bins[0].time,
                  ])}
                  bins={data.bins}
                  days={days}
                />
              ) : (
                <p className="tb-muted py-6 text-center">
                  Нет подтверждённых оплат за период
                </p>
              ))}
          </>
        )}
        <div className="ui-segments grid grid-cols-5" aria-label="Период">
          {[1, 7, 30, 90, 365].map((d) => (
            <button
              key={d}
              aria-pressed={days === d}
              onClick={() => {
                feedback();
                period(d);
              }}
            >
              {d === 365 ? "1Г" : d + "Д"}
            </button>
          ))}
        </div>
        <small>По дате создания загруженных заказов · UTC+5</small>
      </section>
      {history ? (
        <section className="tb-card">
          {!error && !data.rows.length && <p>Нет операций</p>}
          {!error &&
            data.rows.map((e) => (
              <button
                key={e.id}
                className="tb-link tb-row"
                onClick={() => show(e.id)}
              >
                <Receipt />
                <span className="tb-grow">
                  {name(e.source)} · {e.method}
                  <small className="block">{date(e.time)}</small>
                </span>
                <strong>{formatKZT(e.amount)}</strong>
              </button>
            ))}
          {chosen && !error && (
            <Sheet title="Платёж" close={() => show(undefined)}>
              <div className="p-6 tb-stack">
                <h2>Заказ {chosen.code}</h2>
                <strong className="tb-amount">
                  {formatKZT(chosen.amount)}
                </strong>
                <p>Оплата подтверждена</p>
                <p>
                  {name(chosen.source)} · {chosen.method}
                </p>
                <small>Заказ создан {date(chosen.time)} · UTC+5</small>
              </div>
            </Sheet>
          )}
        </section>
      ) : (
        <>
          <h2>Приём платежей</h2>
          <section className="tb-card fin-banks">
            {banks.map((k) => (
              <button key={k} onClick={() => open(k)}>
                <BankMark bank={k} />
                <strong>{providers[k]}</strong>
                <small>{status(k, settings)}</small>
              </button>
            ))}
          </section>
          <div className="workspace-actions pay-actions">
            <button onClick={create}>
              <FilePlus2 />
              Выставить счёт
            </button>
            <button onClick={() => open("history")}>
              <History />
              История платежей
            </button>
          </div>
          <section className="tb-card tb-menu">
            <button className="tb-row tb-link" onClick={() => open("invoice")}>
              <Receipt />
              <strong className="tb-grow">Счета на оплату</strong>
              <ChevronRight />
            </button>
          </section>
          {!error && sources.length > 0 && (
            <>
              <h2>Источники дохода</h2>
              <section className="tb-card tb-menu">
                {sources.map((s) => {
                  const part = summarize(entries, days, now, s, method);
                  return (
                    <button
                      className="tb-row tb-link"
                      key={s}
                      aria-pressed={source === s}
                      onClick={() => {
                        feedback();
                        setSource(source === s ? "" : s);
                        window.scrollTo(0, 0);
                      }}
                    >
                      {s === "web" ? <Store /> : <WalletCards />}
                      <strong className="tb-grow">{name(s)}</strong>
                      <span className="text-right">
                        {formatKZT(part.total)}
                        <br />
                        <Change value={part.change} />
                      </span>
                    </button>
                  );
                })}
              </section>
            </>
          )}
        </>
      )}
    </div>
  );
}
