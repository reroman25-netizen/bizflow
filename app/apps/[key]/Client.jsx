"use client";
import { Account } from "../../../components/pwa/Account";
import { useState, useEffect, useLayoutEffect, useRef } from "react";
import { useParams } from "next/navigation";

import "../../../components/ui/system.css";
import { captureStorefrontAnchor, restoreStorefrontAnchor } from "../../design-system/blocks-studio/scrollAnchor";
import { BlocksBuyer } from "./BlocksBuyer";
import { Renderer } from "../../../components/pwa/Renderer";
/** @param {{ appKey?: string, initialProduct?: string }} props */
export default function Client({ appKey, initialProduct }) {
  const params = useParams();
  const root = "/apps/" + (appKey || params.key);
  const [data, set] = useState(null),
    [page, select] = useState(0);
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
      old = "", previous = "";
    const refresh = async () => {
      const seq = ++ticket;
      if (document.hidden) {
        return;
      }
      try {
        const r = await fetch(root + "/view", {
          cache: "no-store",
          credentials: "same-origin",
        });
        if (!r.ok) throw Error();
        const raw = await r.text();
        if (ticket !== seq) return;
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
      }
    };
    refresh();
    const timer = setInterval(refresh, 12000);
    for (const e of ["pageshow", "focus", "visibilitychange", "pagehide"])
      window.addEventListener(e, refresh);
    return () => {
      ticket++;
      clearInterval(timer);
      for (const e of ["pageshow", "focus", "visibilitychange", "pagehide"])
        window.removeEventListener(e, refresh);
    };
  }, [root]);
  return data?.blocksStudio ? (
    <BlocksBuyer
      key={data.scope.app}
      view={data}
      initialProduct={initialProduct}
      apiBase={root}
      account={data.account && <Account blocksTrigger config={data.account} app={data.scope.app} />}
    />
  ) : data ? (
    <Renderer
      key={data.scope.app}
      mode="public"
      initialProduct={initialProduct}
      apiBase={root}
      account={
        data.account && <Account config={data.account} app={data.scope.app} />
      }
      view={data}
      page={page}
      onPage={select}
    />
  ) : (
    <p role="status">{data === null ? "Загрузка…" : "Приложение недоступно"}</p>
  );
}
