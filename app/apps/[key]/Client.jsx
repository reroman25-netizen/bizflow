"use client";
import { Account } from "../../../components/pwa/Account";
import { useState, useEffect } from "react";
import { useParams } from "next/navigation";

import "../../../components/ui/system.css";
import { Renderer } from "../../../components/pwa/Renderer";
/** @param {{ appKey?: string, initialProduct?: string }} props */
export default function Client({ appKey, initialProduct }) {
  const params = useParams();
  const root = "/apps/" + (appKey || params.key);
  const [data, set] = useState(null),
    [page, select] = useState(0);
  useEffect(() => {
    navigator.serviceWorker
      ?.register(root + "/sw.js", { scope: root })
      .catch(() => {});
    let ticket = 0,
      old = "";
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
        const view = await r.json();
        if (ticket !== seq) return;
        const key = JSON.stringify(view.design);
        if (key !== old) {
          old = key;
          select(0);
        }
        document.title = view.name;
        set(view);
      } catch {
        if (seq === ticket) set(false);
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
  return data ? (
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
