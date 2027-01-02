"use client";

import { useEffect, useState, type FormEvent } from "react";
import { QRCodeSVG } from "qrcode.react";
import { Card, PrimaryButton } from "@/components/business-ui";
import { getSupabaseClient } from "@/lib/supabaseClient";
import { requestStorefrontAddress, storefrontPublicUrl } from "./StorefrontAddress";

type Source = { code: string; label: string; count: number };
type StorefrontReport = { id: string | null; name: string; total: number; sources: Source[] };
type Campaign = { id: string; label: string; code: string };
type Data = { storefronts: StorefrontReport[]; links?: Campaign[] };
const periods = [
  ["today", "Сегодня"], ["7d", "7 дней"], ["30d", "30 дней"], ["all", "Всё время"],
] as const;

async function request(business: string, params: URLSearchParams, options?: RequestInit) {
  const { data: { session } } = await getSupabaseClient().auth.getSession();
  if (!session) throw Error("Войдите в кабинет повторно.");
  const response = await fetch("/api/dashboard/tracking-links?" + params, {
    ...options,
    cache: "no-store",
    headers: {
      Authorization: "Bearer " + session.access_token,
      "X-Tiyin-Business": business,
      "Content-Type": "application/json",
    },
  });
  const data = await response.json();
  if (!response.ok) throw Error(data.error || "Статистика витрин недоступна.");
  return data;
}

export function StorefrontTraffic({ business, app, name, url, mode = "stats", demo = false, selectedPeriod }: {
  business: string;
  app?: string;
  name?: string;
  url?: string;
  mode?: "stats" | "links";
  selectedPeriod?: (typeof periods)[number][0];
  demo?: boolean;
}) {
  const [localPeriod, setPeriod] = useState<(typeof periods)[number][0]>("7d");
  const period = selectedPeriod ?? localPeriod;
  const [reportData, setData] = useState<{ key: string; value: Data }>();
  const reportKey = business + "/" + (app ?? "") + "/" + period;
  const data = reportData?.key === reportKey ? reportData.value : undefined;
  const [periodError, setPeriodError] = useState("");
  const [feedback, setFeedback] = useState("");
  const [operationError, setOperationError] = useState("");
  const [label, setLabel] = useState("");
  const [version, refresh] = useState(0);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (demo) return;
    const controller = new AbortController();
    setPeriodError("");
    setData(undefined);
    const params = new URLSearchParams(app ? { app, period } : { overview: "1", period });
    if (selectedPeriod) params.set("calendar", "1");
    void request(business, params, { signal: controller.signal }).then(
      (next) => { if (!controller.signal.aborted) setData({ key: reportKey, value: next }); },
      (error) => { if (!controller.signal.aborted) setPeriodError(error.message); },
    );
    return () => controller.abort();
  }, [app, business, period, version, demo, selectedPeriod, reportKey]);

  const [address, setAddress] = useState<{ slug: string | null }>();
  const [addressError, setAddressError] = useState("");
  const [addressAttempt, retryAddress] = useState(0);
  useEffect(() => {
    if (mode !== "links" || !app || !url || demo) return;
    setAddress(undefined);
    setAddressError("");
    const controller = new AbortController();
    void requestStorefrontAddress(business, app, { signal: controller.signal }).then(
      (value) => { if (!controller.signal.aborted) setAddress(value); },
      (error) => { if (!controller.signal.aborted) setAddressError(error.message); },
    );
    return () => controller.abort();
  }, [business, app, url, mode, demo, addressAttempt]);

  async function updateLink(e: FormEvent | null, id?: string) {
    e?.preventDefault();
    if (busy || (!id && !label.trim())) return;
    if (id && !window.confirm("Удалить рекламную ссылку?")) return;
    setBusy(true);
    setOperationError("");
    setFeedback("");
    try {
      const params = new URLSearchParams(app ? { app } : { overview: "1" });
      if (id) params.set("id", id);
      await request(business, params, id ? { method: "DELETE" }
        : { method: "POST", body: JSON.stringify({ label: label.trim() }) });
      if (!id) setLabel("");
      setFeedback(id ? "Ссылка удалена" : "Ссылка создана");
      refresh((value) => value + 1);
    } catch (error) {
      setOperationError(error instanceof Error ? error.message : "Не удалось сохранить ссылку.");
    } finally {
      setBusy(false);
    }
  }

  async function copy(value: string) {
    setOperationError("");
    try {
      await navigator.clipboard.writeText(value);
      setFeedback("Ссылка скопирована");
    } catch {
      setOperationError("Не удалось скопировать. Выделите адрес и скопируйте вручную.");
    }
  }

  const reports = data?.storefronts.filter((report) => report.id || report.total > 0) ?? [];
  const highest = Math.max(1, ...reports.map((report) => report.total));

  if (mode === "links") {
    if (!url) return <Card><p>Публичная ссылка появится, когда витрина станет доступна покупателям.</p></Card>;
    if (addressError) return <Card><p role="alert">{addressError}</p>
      <button type="button" onClick={() => retryAddress((count) => count + 1)}>Повторить</button>
    </Card>;
    if (!address) return <p role="status">Загрузка ссылки…</p>;
    const publicUrl = storefrontPublicUrl(address.slug, url);
    const refUrl = (code: string) => {
      const target = new URL(publicUrl);
      if (address.slug && code === "qr") target.searchParams.set("via", "app");
      target.searchParams.set("ref", code);
      return target.href;
    };
    return <div className="space-y-4">
      <Card>
        <div className="space-y-3 text-center" style={{ overflowWrap: "anywhere" }}>
          <strong>{name}</strong>
          <div><QRCodeSVG value={refUrl("qr")} marginSize={4} size={200} /></div>
          <a href={publicUrl} target="_blank" rel="noopener">{publicUrl}</a>
          <div className="flex flex-wrap justify-center gap-2">
            {typeof navigator !== "undefined" && typeof navigator.share === "function" && <button type="button" onClick={() => {
              void navigator.share({ title: name, url: publicUrl }).catch(error => {
                if (error.name !== "AbortError") void copy(publicUrl);
              });
            }}>Поделиться</button>}
            <button type="button" onClick={() => void copy(publicUrl)}>Скопировать ссылку</button>
            <button type="button" onClick={() => window.print()}>Распечатать QR-код</button>
          </div>
          <p className="tb-muted">Переходы по QR учитываются отдельно.</p>
        </div>
      </Card>
      <Card>
        <h3>Установка на телефон</h3>
        <p>Откройте витрину в Safari на iPhone и выберите «Поделиться → На экран Домой». В Chrome на Android откройте меню и выберите установку или добавление на главный экран.</p>
        <a className="ta-action" href={url} target="_blank" rel="noopener">Открыть для установки</a>
      </Card>
      <Card>
        <form className="space-y-3" onSubmit={(event) => void updateLink(event)}>
          <h3>Ссылки для рекламы и соцсетей</h3>
          <label className="am-field">Название ссылки
            <input className="ta-input" value={label} maxLength={50} placeholder="Например, TikTok"
              onChange={(event) => setLabel(event.target.value)} />
          </label>
          <PrimaryButton disabled={busy || !label.trim()} type="submit">Сгенерировать ссылку</PrimaryButton>
        </form>
        {data?.links?.map((link) => <div className="mt-3 space-y-1" key={link.id}>
          <strong>{link.label}</strong>
          <p className="break-all tb-muted">{refUrl(link.code)}</p>
          <div className="flex flex-wrap gap-3">
            <button type="button" onClick={() => void copy(refUrl(link.code))}>Копировать {link.label}</button>
            <button type="button" disabled={busy} onClick={() => void updateLink(null, link.id)}>Удалить</button>
          </div>
        </div>)}
        {periodError && <p role="alert">{periodError}</p>}
        {operationError && <p role="alert">{operationError}</p>}
        {feedback && <p role="status">{feedback}</p>}
      </Card>
    </div>;
  }

  return <div className="space-y-4">
    {!selectedPeriod && <div className="flex flex-wrap gap-2" aria-label="Период статистики">
      {periods.map(([value, title]) => <button key={value} type="button"
        className={period === value ? "font-semibold text-tiyin-blue" : "tb-muted"}
        aria-pressed={period === value} onClick={() => setPeriod(value)}>{title}</button>)}
    </div>}
    {periodError ? <Card><p role="alert">{periodError}</p>
      <button type="button" onClick={() => refresh((value) => value + 1)}>Повторить</button>
    </Card> : !data && !demo ? <p role="status">Загрузка статистики…</p>
      : !reports.length ? <Card><p>Переходов пока нет.</p></Card>
      : reports.map((report) => <Card key={report.id ?? "legacy"}>
        <div className="space-y-3">
          <div className="flex items-baseline justify-between gap-3">
            <h3>{report.name}</h3>
            <strong>{report.total} перех.</strong>
          </div>
          {!app && <div className="h-1.5 overflow-hidden rounded-full bg-tiyin-bg" aria-hidden="true">
            <div className="h-full bg-tiyin-blue" style={{ width: report.total / highest * 100 + "%" }} />
          </div>}
          {report.sources.length ? <ul className="space-y-1">
            {report.sources.map((source) => <li key={source.code} className="flex justify-between gap-3">
              <span>{source.label}</span><span>{source.count}</span>
            </li>)}
          </ul> : <p className="tb-muted">Переходов за период нет.</p>}
        </div>
      </Card>)}
  </div>;
}
