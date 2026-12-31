"use client";

import { useEffect, useState } from "react";
import { getSupabaseClient } from "@/lib/supabaseClient";
import { slugify } from "@/lib/format";

export async function requestStorefrontAddress(business: string, app: string, options?: {
  slug?: string;
  signal?: AbortSignal;
}): Promise<{ slug: string | null }> {
  const { data: { session } } = await getSupabaseClient().auth.getSession();
  if (!session) throw Error("Войдите в кабинет повторно.");
  const editing = options?.slug !== undefined;
  const response = await fetch("/api/dashboard/storefront-address?app=" + encodeURIComponent(app), {
    signal: options?.signal,
    method: editing ? "PUT" : "GET",
    headers: {
      Authorization: "Bearer " + session.access_token,
      "X-Tiyin-Business": business,
      "Content-Type": "application/json",
    },
    body: editing ? JSON.stringify({ slug: options.slug }) : undefined,
    cache: "no-store",
  });
  const data = await response.json();
  if (!response.ok) throw Error(data.error || "Короткий адрес временно недоступен.");
  return data;
}

export function storefrontPublicUrl(slug: string | null, fallback: string) {
  return slug ? new URL("/" + slug, fallback).href : fallback;
}

export function StorefrontAddress({ business, app, name, lock, onSaved }: {
  business: string; app: string; name: string; lock: (busy: boolean) => void; onSaved?: () => void;
}) {
  const [value, setValue] = useState("");
  const [current, setCurrent] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [attempt, retry] = useState(0);
  const suggestion = slugify(name).replace(/-$/, "");
  useEffect(() => {
    const controller = new AbortController();
    setReady(false);
    setError("");
    void requestStorefrontAddress(business, app, { signal: controller.signal }).then(
      ({ slug }) => {
        if (controller.signal.aborted) return;
        setCurrent(slug);
        setValue(slug ?? suggestion);
        setReady(true);
      },
      (failure) => { if (!controller.signal.aborted) setError(failure.message); },
    );
    return () => controller.abort();
  }, [business, app, attempt, suggestion]);

  async function save() {
    setNotice("");
    setError("");
    setSaving(true);
    lock(true);
    try {
      const result = await requestStorefrontAddress(business, app, { slug: value.trim().toLowerCase() });
      setCurrent(result.slug);
      setValue(result.slug ?? suggestion);
      setNotice("Адрес сохранён.");
      onSaved?.();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Не удалось сохранить адрес.");
    } finally {
      setSaving(false);
      lock(false);
    }
  }

  return <div className="space-y-2">
    <label className="am-field">
      Короткий адрес витрины
      <span className="flex items-center gap-2">
        <span className="tb-muted shrink-0 whitespace-nowrap">tiyin.kz/</span>
        <input className="ta-input min-w-0" value={value} placeholder="moy-magazin"
          autoCapitalize="none" autoCorrect="off" spellCheck={false} maxLength={40}
          disabled={!ready || saving} onChange={(event) => {
            setValue(event.target.value.toLowerCase());
            setNotice("");
          }} />
      </span>
    </label>
    {ready ? <button type="button" className="ta-action" onClick={() => void save()}
      disabled={saving || !value.trim() || value.trim() === current}>
      {saving ? "Сохраняем адрес…" : "Сохранить адрес"}
    </button> : error ? <button type="button" onClick={() => retry((count) => count + 1)}>Повторить</button>
      : <p role="status">Загрузка адреса…</p>}
    {notice && <p role="status">{notice}</p>}
    {error && <p role="alert">{error}</p>}
  </div>;
}
