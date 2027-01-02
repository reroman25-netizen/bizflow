"use client";
import { Account } from "../../../components/pwa/Account";
import { useState, useEffect, useLayoutEffect, useRef } from "react";
import { useParams } from "next/navigation";

import "../../../components/ui/system.css";
import { captureStorefrontAnchor, restoreStorefrontAnchor } from "../../design-system/blocks-studio/scrollAnchor";
import { BlocksBuyer } from "./BlocksBuyer";
import { Renderer } from "../../../components/pwa/Renderer";
/** @param {{ appKey?: string, initialProduct?: string, initialAccount?: boolean }} props */
export default function Client({ appKey, initialProduct, initialAccount }) {
  const params = useParams();
  const root = "/apps/" + (appKey || params.key);
  const [data, set] = useState(null),
    [page, select] = useState(0);
  const [linkedProduct, setLinkedProduct] = useState(initialProduct);
  useEffect(() => {
    if (initialProduct) return;
    const launch = () => {
      const bridge = window.Telegram?.WebApp;
      const value = bridge?.initDataUnsafe?.start_param ||
        new URLSearchParams(window.location.search).get("tgWebAppStartParam") || "";
      const match = /^product_([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/i.exec(value);
      if (match) setLinkedProduct(match[1]);
    };
    launch();
    window.addEventListener("tiyin-telegram-ready", launch);
    return () => window.removeEventListener("tiyin-telegram-ready", launch);
  }, [initialProduct]);
  const anchor = useRef(undefined);
  useLayoutEffect(() => {
    if (data?.blocksStudio) restoreStorefrontAnchor(document, anchor.current);
    anchor.current = undefined;
  }, [data]);
  useEffect(() => {
    navigator.serviceWorker
      ?.register(root + "/sw.js", { scope: root })
      .catch(() => {});
    let ticket = 0,
      old = "", previous = "", etag = "";
    let pending = false;
    const refresh = async () => {
      if (document.hidden || pending) return;
      const seq = ++ticket;
      pending = true;
      try {
        const r = await fetch(root + "/view", {
          cache: "no-store",
          credentials: "same-origin",
          headers: etag ? { "If-None-Match": etag } : undefined,
        });
        if (r.status === 304) return;
        if (!r.ok) throw Error();
        const raw = await r.text();
        if (ticket !== seq) return;
        etag = r.headers.get("etag") || "";
        if (raw === previous) {
          set((current) => current || JSON.parse(raw));
          return;
        }
        previous = raw;
        const view = JSON.parse(raw);
        if (view.blocksStudio)
          anchor.current = captureStorefrontAnchor(document, view.blocksStudio.plan);
        const key = JSON.stringify(view.design);
        if (key !== old) {
          old = key;
          select(0);
        }
        document.title = view.name;
        set(view);
      } catch {
        if (seq === ticket) set((current) => current?.blocksStudio ? current : false);
      } finally {
        pending = false;
      }
    };
    refresh();
    const timer = setInterval(refresh, 12000);
    for (const e of ["pageshow", "focus", "visibilitychange", "pagehide", "online"])
      window.addEventListener(e, refresh);
    return () => {
      ticket++;
      clearInterval(timer);
      for (const e of ["pageshow", "focus", "visibilitychange", "pagehide", "online"])
        window.removeEventListener(e, refresh);
    };
  }, [root]);
  const appId = data?.scope?.app;
  useEffect(() => {
    if (!appId) return;
    const search = new URLSearchParams(window.location.search);
    const ref = (search.get("ref") || search.get("src") || "direct")
      .toLowerCase().replace(/[^a-z0-9_-]/g, "").slice(0, 48) || "direct";
    const key = "tiyin_app_visit_" + appId + "_" + ref;
    const now = Date.now();
    try {
      const previous = Number(window.sessionStorage.getItem(key) || 0);
      if (now - previous < 30 * 60 * 1000) return;
      window.sessionStorage.setItem(key, String(now));
    } catch {
      // Some WebViews deny session storage; opening the storefront still works.
    }
    const retry = () => {
      try {
        if (window.sessionStorage.getItem(key) === String(now)) window.sessionStorage.removeItem(key);
      } catch {}
    };
    void fetch("/api/track-visit", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ appId, ref }),
      keepalive: true,
    }).then((response) => { if (!response.ok) retry(); }, retry);
  }, [appId]);
  return data?.blocksStudio ? (
    <BlocksBuyer
      key={data.scope.app + ":" + (linkedProduct ?? "")}
      view={data}
      initialProduct={linkedProduct}
      initialAccount={initialAccount}
      apiBase={root}
      account={data.account && <Account blocksTrigger initialOpen={initialAccount} config={data.account} app={data.scope.app} />}
    />
  ) : data ? (
    <Renderer
      key={data.scope.app + ":" + (linkedProduct ?? "")}
      mode="public"
      initialProduct={linkedProduct}
      apiBase={root}
      account={
        data.account && <Account initialOpen={initialAccount} config={data.account} app={data.scope.app} />
      }
      view={data}
      page={page}
      onPage={select}
    />
  ) : (
    <p role="status">{data === null ? "Загрузка…" : "Приложение недоступно"}</p>
  );
}
