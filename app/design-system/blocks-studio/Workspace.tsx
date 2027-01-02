"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { getSupabaseClient } from "@/lib/supabaseClient";
import Storefront from "./Storefront";
import { requestStorefrontAddress, storefrontPublicUrl } from "@/app/dashboard/StorefrontAddress";
import { captureStorefrontAnchor, restoreStorefrontAnchor } from "./scrollAnchor";
import type { StudioPlan } from "./model";
import type { StudioData } from "./catalog-live/model";

const path = "/design-system/blocks-studio/catalog-live";
export const endpoint = path + "/data";

export class RequestError extends Error {
  constructor(readonly status: number) {
    super(String(status));
  }
}
export async function accessToken() {
  const { data } = await getSupabaseClient().auth.getSession();
  if (!data.session) throw new RequestError(401);
  return data.session.access_token;
}

export function Workspace({ app, guest = false, embedded, activeScreen = true, onLogo, connectBack, entryMode, onPublication }: {
  app: string;
  guest?: boolean;
  embedded?: boolean;
  activeScreen?: boolean;
  entryMode?: "edit" | "buyer";
  onPublication?: (app: string, published: boolean) => void;
  onLogo?: (app: string, logo: string | undefined) => void;
  connectBack?: (handler: (() => boolean) | null) => void;
}) {
  const [data, setData] = useState<StudioData>();
  const [error, setError] = useState("");
  const [saveError, setSaveError] = useState<number>();
  const [saving, setSaving] = useState(false);
  const active = useRef<StudioData>(undefined);
  const revision = useRef(0);
  const pending = useRef<StudioPlan>(undefined);
  const writing = useRef(false);
  const generation = useRef(0);
  const etag = useRef("");
  const status = useRef<number>(undefined);
  const storefront = useRef<HTMLDivElement>(null);
  const scrollAnchor = useRef<{ id: string; top: number }>(undefined);
  const url = endpoint + "?app=" + encodeURIComponent(app) + (embedded ? "&surface=workspace" : "");

  const request = useCallback(async (method = "GET", payload?: unknown) => {
    const access = guest || method === "POST" ? "" : await accessToken();
    const response = await fetch(url, {
      method, cache: "no-store",
      headers: {
        ...(access ? { Authorization: "Bearer " + access } : {}),
        ...(payload ? { "Content-Type": "application/json" } : {}),
        ...(guest && method === "GET" && etag.current ? { "If-None-Match": etag.current } : {}),
      },
      body: payload ? JSON.stringify(payload) : undefined,
    });
    if (response.status === 304) return null;
    if (!response.ok) throw new RequestError(response.status);
    const body = await response.json();
    if (guest && method === "GET") etag.current = response.headers.get("etag") ?? "";
    return body;
  }, [guest, url]);

  const refresh = useCallback(async () => {
    if (writing.current || pending.current) return;
    const sequence = ++generation.current;
    const next: StudioData | null = await request();
    if (!next || sequence !== generation.current || writing.current || pending.current) return;
    if (guest && active.current && storefront.current)
      scrollAnchor.current = captureStorefrontAnchor(storefront.current, next.plan);
    revision.current = next.revision;
    active.current = next;
    setData(next);
  }, [guest, request]);

  useLayoutEffect(() => {
    const anchor = scrollAnchor.current;
    scrollAnchor.current = undefined;
    if (storefront.current) restoreStorefrontAnchor(storefront.current, anchor);
  }, [data]);

  useEffect(() => {
    let mounted = true;
    if (!activeScreen) return;
    refresh().catch((error) => {
      if (!mounted) return;
      setError(error instanceof RequestError && error.status === 404
        ? "Витрина недоступна."
        : "Не удалось открыть витрину. Обновите страницу.");
    });
    return () => { mounted = false; generation.current++; };
  }, [activeScreen, refresh]);

  useEffect(() => {
    if (!guest) return;
    const update = () => {
      if (!document.hidden) void refresh().catch(() => undefined);
    };
    const timer = window.setInterval(update, 2500);
    window.addEventListener("focus", update);
    window.addEventListener("pageshow", update);
    document.addEventListener("visibilitychange", update);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", update);
      window.removeEventListener("pageshow", update);
      document.removeEventListener("visibilitychange", update);
    };
  }, [guest, refresh]);

  useEffect(() => {
    const confirmLeave = (event: BeforeUnloadEvent) => {
      if (pending.current) event.preventDefault();
    };
    window.addEventListener("beforeunload", confirmLeave);
    return () => window.removeEventListener("beforeunload", confirmLeave);
  }, []);

  async function flush(retry = false) {
    if (writing.current || !pending.current) return;
    writing.current = true;
    setSaving(true);
    try {
      if (retry && status.current === 409) {
        // An intentional retry after conflict may replace only this storefront.
        // If another write follows this read, the compare-and-set conflicts again.
        const latest: StudioData = await request();
        revision.current = latest.revision;
      }
      status.current = undefined;
      setSaveError(undefined);
      while (pending.current) {
        const plan: StudioPlan = pending.current;
        const saved: StudioData = await request("PUT", { revision: revision.current, plan });
        revision.current = saved.revision;
        if (pending.current === plan) {
          pending.current = undefined;
          active.current = saved;
          setData(saved);
        }
      }
    } catch (error) {
      status.current = error instanceof RequestError ? error.status : 503;
      setSaveError(status.current);
    } finally {
      writing.current = false;
      setSaving(false);
    }
  }

  function save(plan: StudioPlan) {
    if (!active.current) return;
    pending.current = plan;
    active.current = { ...active.current, plan };
    setData(active.current);
    if (!status.current) void flush();
  }

  const business = data?.owner?.business.id;
  const logo = data?.owner?.catalog.company.logoImage;
  const [publicHref, setPublicHref] = useState<string>();
  const published = data?.published === true;
  useEffect(() => {
    if (business) onPublication?.(app, published);
  }, [app, business, onPublication, published]);
  useEffect(() => {
    if (business) onLogo?.(app, logo);
  }, [app, business, logo, onLogo]);

  useEffect(() => {
    setPublicHref(undefined);
    if (!embedded || !activeScreen || !business || !published) return;
    let pending: AbortController | undefined;
    const refresh = () => {
      if (document.hidden) return;
      pending?.abort();
      const request = new AbortController();
      pending = request;
      void requestStorefrontAddress(business, app, { signal: request.signal }).then(
        ({ slug }) => {
          if (!request.signal.aborted) {
            const fallback = new URL("/apps/" + app, window.location.origin).href;
            setPublicHref(storefrontPublicUrl(slug, fallback));
          }
        },
        () => { if (!request.signal.aborted) setPublicHref(undefined); },
      );
    };
    refresh();
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      pending?.abort();
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [app, business, embedded, activeScreen, published]);

  if (!data) return <p role={error ? "alert" : "status"}>{error || "Загрузка витрины…"}</p>;
  const owner = data.owner;
  return <>
    {error && <p role="alert">{error}</p>}
    <div ref={storefront}>
      <Storefront connected={{
        plan: data.plan,
        brandColor: data.brandColor,
        catalog: owner?.catalog ?? data.storefront,
        buyer: data.storefront,
        save,
        readOnly: guest,
        embedded,
        entryMode,
        connectBack,
        saveFeedback: saveError ? (
          <div className="studio-save" role="alert">
            {saveError === 409
              ? "Другой сеанс уже сохранил изменения. Ваши правки остались в редакторе."
              : "Сохранение не удалось. Ваши правки остались в редакторе."}
            <button type="button" onClick={() => {
              if (saveError === 409 && !window.confirm("Заменить текущую версию витрины вашими правками?")) return;
              void flush(true);
            }}>{saveError === 409 ? "Сохранить мою версию" : "Повторить сохранение"}</button>
          </div>
        ) : saving ? <div className="studio-save" role="status">Сохранение…</div> : null,
        publicHref: published ? (embedded ? publicHref : "/apps/" + app) : undefined,
      }} />
    </div>
  </>;
}
