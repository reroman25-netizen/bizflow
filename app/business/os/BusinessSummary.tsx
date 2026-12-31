"use client";

import { ArrowDown, ArrowUp, ChevronRight, Minus, Plus, Store } from "lucide-react";
import { useState } from "react";
import { formatKZT } from "@/lib/format";

export type HomeApp = { id: string; name: string; logoUrl?: string };
type Turnover = { total: number; previous: number; change: number | null };
const percent = new Intl.NumberFormat("ru-KZ", { maximumFractionDigits: 1 });
const signed = (amount: number) => (amount > 0 ? "+" : amount < 0 ? "−" : "") + formatKZT(Math.abs(amount));

export function BusinessTurnover({ value, error, open }: { value?: Turnover; error?: boolean; open: () => void }) {
  const difference = value ? value.total - value.previous : 0;
  const comparable = value?.change != null;
  const tone = difference > 0 ? "positive" : difference < 0 ? "negative" : "neutral";
  const Trend = difference > 0 ? ArrowUp : difference < 0 ? ArrowDown : Minus;
  return <section className="ui-panel os-turnover" aria-labelledby="os-turnover-title">
    <div className="os-section-line">
      <h2 id="os-turnover-title">Оборот бизнеса</h2>
      <button type="button" className="os-section-link" onClick={open}>Финансы <ChevronRight size={15} aria-hidden /></button>
    </div>
    {value ? <>
      <strong className="os-turnover-amount">{formatKZT(value.total)}</strong>
      <div className="os-turnover-details" data-tone={comparable ? tone : "neutral"}>
        {comparable ? <>
          <span className="os-trend"><Trend size={14} aria-hidden />{difference < 0 ? "−" : ""}{percent.format(Math.abs(value.change!))}%</span>
          <strong>{signed(difference)}</strong>
        </> : <span>Нет данных для сравнения</span>}
        <span className="os-period">За месяц</span>
      </div>
    </> : <p className="os-status" role={error ? "alert" : "status"}>
      {error ? "Не удалось загрузить оборот" : "Загружаем оборот…"}
    </p>}
  </section>;
}

function AppIcon({ url }: { url?: string }) {
  const [broken, setBroken] = useState<string>();
  return url && broken !== url ? <img src={url} alt="" loading="lazy" onError={() => setBroken(url)} />
    : <Store size={23} aria-hidden />;
}

export function MyApps({ items, busy, warning, list, enter, create }: {
  items: readonly HomeApp[]; busy: boolean; warning?: string;
  list: () => void; enter: (id: string) => void; create: () => void;
}) {
  return <section className="os-section" aria-labelledby="os-apps-title">
    <div className="os-section-line">
      <h2 id="os-apps-title">Мои приложения</h2>
      <button type="button" className="os-section-link" onClick={list}>Все приложения</button>
    </div>
    <div className="ui-panel">
      <div className="os-apps-rail">
        {items.map((app) => <button key={app.id} type="button" disabled={busy}
          title={app.name} onClick={() => enter(app.id)}>
          <span className="os-app-icon"><AppIcon url={app.logoUrl} /></span>
          <span>{app.name}</span>
        </button>)}
        <button type="button" onClick={create}>
          <span className="os-app-icon os-app-create"><Plus size={24} aria-hidden /></span>
          <span>Создать</span>
        </button>
      </div>
      {warning && <p className="os-status os-app-status" role="alert">{warning}</p>}
    </div>
  </section>;
}
