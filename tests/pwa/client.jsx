import { Account } from "../../components/pwa/Account";
import { useState, useEffect } from "react";
import { createRoot } from "react-dom/client";
import "../../components/ui/system.css";
import { Renderer } from "../../components/pwa/Renderer";
if (document.querySelector("link[rel=manifest]") && navigator.serviceWorker)
  navigator.serviceWorker
    .register(location.pathname + "/sw.js", { scope: location.pathname })
    .catch(() => {});
function Client() {
  const [data, set] = useState(null),
    [page, select] = useState(0);
  useEffect(() => {
    let ticket = 0,
      old = "";
    const refresh = async () => {
      const seq = ++ticket;
      if (document.hidden) {
        return;
      }
      try {
        const r = await fetch(location.pathname + "/view", {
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
  }, []);
  return data ? (
    <Renderer
      key={data.scope.app}
      mode="public"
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
createRoot(document.querySelector("#root")).render(<Client />);
