"use client";

import { useState } from "react";
import { CheckCircle2, ChevronRight, LayoutGrid, Map, UserRoundPlus, Wallet } from "lucide-react";
import { formatKZT } from "@/lib/format";

export type DispatchSource = { id: string; name: string; logoUrl?: string; tone?: "all" | "pay" | "alt" };
export type DispatchStatus = "all" | "pending" | "active" | "delivered";
export type DispatchOrderRow = {
  key: string;
  code?: string;
  source: DispatchSource;
  address?: string;
  createdAt?: string;
  status: string;
  group: Exclude<DispatchStatus, "all"> | "history";
  courier?: string;
  fee?: number | null;
  action?: "assign" | "reassign";
};

const statuses: { id: DispatchStatus; label: string }[] = [
  { id: "all", label: "Все" }, { id: "pending", label: "Ожидают" },
  { id: "active", label: "В пути" }, { id: "delivered", label: "Завершённые" },
];

const time = new Intl.DateTimeFormat("ru-KZ", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Almaty" });

function SourceIcon({ source, small }: { source: DispatchSource; small?: boolean }) {
  const [failedUrl, setFailedUrl] = useState<string>();
  return <span className={`ds-logo${small ? " ds-logo-small" : ""}`} data-tone={source.tone} aria-hidden>
    {source.logoUrl && source.logoUrl !== failedUrl
      // URLs are resolved by the existing TIYIN APPS logo endpoint.
      ? <img src={source.logoUrl} alt="" onError={() => setFailedUrl(source.logoUrl)} />
      : source.tone === "all" ? <LayoutGrid size={20} />
        : source.tone === "pay" ? <Wallet size={20} /> : source.name.slice(0, 1).toUpperCase()}
  </span>;
}

export function DispatchSources({ sources, scope, select }: {
  sources: DispatchSource[];
  scope: string;
  select: (id: string) => void;
}) {
  return <section aria-labelledby="ds-sources-title">
    <h2 id="ds-sources-title">Подключённые сервисы</h2>
    <div className="ds-strip ds-sources" aria-label="Источник заказа" role="group">
      {sources.map(source => <button key={source.id} type="button" className="ds-source"
        aria-pressed={scope === source.id} onClick={() => select(source.id)}>
        <SourceIcon source={source} /><span>{source.name}</span>
      </button>)}
    </div>
  </section>;
}

export function DispatchOrders({ rows, filter, selectFilter, map, open, assign, busy, loading }: {
  rows: DispatchOrderRow[];
  filter: DispatchStatus;
  selectFilter: (id: DispatchStatus) => void;
  map: () => void;
  open: (key: string) => void;
  assign: (key: string) => void;
  busy: boolean;
  loading: boolean;
}) {
  const visible = rows.filter(row => filter === "all" || row.group === filter || (filter === "delivered" && row.group === "history"));
  return <section aria-labelledby="ds-orders-title" aria-busy={loading}>
    <div className="ds-between">
      <h2 id="ds-orders-title">Заказы</h2>
      <button type="button" className="ds-order-map" onClick={map}><Map size={16} />Карта</button>
    </div>
    <div className="ds-strip ds-filters" aria-label="Статус доставки" role="group">
      {statuses.map(status => <button key={status.id} type="button" className="ds-pill"
        aria-pressed={filter === status.id} onClick={() => selectFilter(status.id)}>{status.label}</button>)}
    </div>
    <div className="ds-orders">
      {visible.length === 0 && <p className="ds-card ds-order ds-muted text-sm">{loading ? "Загружаем заказы…" : "Заказов пока нет"}</p>}
      {visible.map(row => {
        const ordered = row.createdAt && Number.isFinite(Date.parse(row.createdAt)) ? time.format(new Date(row.createdAt)) : null;
        const tone = row.group === "pending" ? "ds-amber" : row.group === "active" ? "ds-blue" : row.group === "delivered" ? "ds-green" : "ds-muted";
        return <article key={row.key} className="ds-card ds-order">
          <button type="button" className="ds-order-open" onClick={() => open(row.key)} aria-label={`Подробнее: ${row.code || "заказ"} · ${row.source.name}`}>
            <span className="ds-between">
              <span className="ds-order-title"><SourceIcon small source={row.source} />
                <span className="truncate">{row.code || "Заказ"} · {row.source.name}</span>
              </span>
              {ordered && <time dateTime={row.createdAt}>{ordered}</time>}
            </span>
            <span className="ds-address">{row.address || "Адрес не указан"}</span>
          </button>
          <div className="ds-between">
            <div className="ds-order-meta">
              <div className={tone}>{row.status}</div>
              {row.courier ? <div className="ds-muted">Курьер: {row.courier}</div>
                : typeof row.fee === "number" ? <div className="ds-muted">Доставка · {formatKZT(row.fee)}</div> : null}
            </div>
            {row.action ? <button type="button" className="ds-pill ds-order-action" disabled={busy}
              onClick={() => assign(row.key)}><UserRoundPlus size={15} />{row.action === "reassign" ? "Переназначить" : "Назначить"}</button>
              : <span aria-hidden className={`p-2 ${tone}`}>
                {row.group === "delivered" ? <CheckCircle2 size={17} /> : <ChevronRight size={17} />}
              </span>}
          </div>
        </article>;
      })}
    </div>
  </section>;
}
