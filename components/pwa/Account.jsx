import { useState, useEffect, useRef } from "react";
import { UserRound } from "lucide-react";
import { Button } from "../ui/Button";
import { Sheet } from "../ui/Sheet";
import { Buyer } from "./Buyer";
import "../storefront/buyer.css";
import "./account-history.css";
import "./account.css";

export function Account({ config, app, blocksTrigger = false, initialOpen = false }) {
  const [callback] = useState(() => new URLSearchParams(location.search));
  const [open, show] = useState(initialOpen || callback.has("code") || callback.has("error"));
  return (
    <>
      <button className={blocksTrigger ? "cta dark" : undefined}
        aria-label={blocksTrigger ? undefined : "Профиль"} onClick={() => show(true)}>
        {blocksTrigger ? "Войти" : <UserRound size={21} />}
      </button>
      {open && (
        <Sheet title="Профиль" close={() => show(false)}>
          <Profile config={config} app={app} callback={callback} />
        </Sheet>
      )}
    </>
  );
}
function Profile({ config, app, callback }) {
  const [status, set] = useState("loading"),
    [email, address] = useState(config.endpoint ? "" : "demo@example.org"),
    [challenge, ticket] = useState(null),
    [code, pin] = useState(""),
    [message, note] = useState(""),
    [busy, wait] = useState(false),
    [expired, expire] = useState(false);
  const [telegram, setTelegram] = useState(null);
  const [telegramPin, setTelegramPin] = useState("");
  const [miniAppData, setMiniAppData] = useState("");
  const channel = useRef(null);
  useEffect(() => {
    if (!config.telegram) return;
    const ready = () => setMiniAppData(window.Telegram?.WebApp?.initData || "");
    ready();
    window.addEventListener("tiyin-telegram-ready", ready);
    return () => window.removeEventListener("tiyin-telegram-ready", ready);
  }, [config.telegram]);
  const api = async (action, data = {}) => {
    const r = await fetch(
      config.endpoint
        ? config.endpoint + "/" + action
        : "/auth43/pwa-" + config.key + "/" + action,
      {
        method: "POST",
        cache: "no-store",
        redirect: "error",
        headers: {
          "Content-Type": "application/json",
          "X-Tiyin-CSRF": "1",
          "X-PWA-App": app,
        },
        body: JSON.stringify(data),
      },
    );
    if (!r.ok) throw Error();
    return r.json();
  };
  const lock = (fn) =>
    navigator.locks ? navigator.locks.request("login-" + config.key, fn) : fn();
  function guest(text) {
    set("guest");
    ticket(null);
    pin("");
    setTelegram(null);
    setTelegramPin("");
    note(text);
  }
  async function check() {
    try {
      let s = await api("check");
      if (Date.parse(s.expires) - Date.now() < 300000) {
        try {
          s = await api("rotate");
        } catch {
          s = await api("check");
        }
      }
      set(s.status);
    } catch {
      const seen = sessionStorage.getItem("pwa-seen:" + app);
      guest(seen ? "Сессия истекла. Войдите снова." : "");
    }
  }
  async function run(fn, error) {
    wait(true);
    note("");
    try {
      await lock(fn);
    } catch {
      note(error);
    } finally {
      wait(false);
    }
  }
  async function finish(state, value) {
    try {
      await api("finish", { state, code: value });
    } catch (e) {
      if (config.endpoint) {
        ticket(null);
        pin("");
      }
      throw e;
    }
    ticket(null);
    pin("");
    await check();
    channel.current?.postMessage("changed");
  }
  useEffect(() => {
    const ch =
      typeof BroadcastChannel !== "undefined"
        ? new BroadcastChannel("profile-" + app)
        : null;
    channel.current = ch;
    if (ch)
      ch.onmessage = () => {
        set("loading");
        lock(check);
      };
    if (callback.has("code") || callback.has("error")) {
      const state = callback.get("state"),
        value = callback.get("code");
      history.replaceState(null, "", location.pathname);
      for (const field of ["state", "code", "error"]) callback.delete(field);
      guest("");
      if (value && state)
        run(
          () => finish(state, value),
          "Не удалось подтвердить вход через Google.",
        );
      else note("Вход через Google отменён.");
    } else lock(check);
    return () => ch?.close();
  }, []);
  const signed = ["registered", "pending"].includes(status);
  useEffect(() => {
    if (!signed) return;
    sessionStorage.setItem("pwa-seen:" + app, "1");
    const interval = setInterval(() => {
      if (!document.hidden) lock(check);
    }, 60000);
    return () => clearInterval(interval);
  }, [signed]);
  useEffect(() => {
    if (!challenge) return;
    const t = setTimeout(
      () => expire(true),
      Math.max(0, challenge.until - Date.now()),
    );
    return () => clearTimeout(t);
  }, [challenge]);
  const send = () =>
    run(async () => {
      const until = Date.now() + 180000;
      const result = await api("start", { email });
      ticket({ ...result, until });
      pin("");
      expire(false);
    }, "Не удалось отправить код. Проверьте почту и повторите через несколько секунд.");
  function startTelegram() {
    run(async () => {
      const next = await api(signed ? "telegram-link-start" : "telegram-start");
      const url = new URL(next.url);
      if (url.origin !== "https://t.me") throw Error();
      setTelegram({ ...next, link: signed });
      setTelegramPin("");
    }, "Не удалось запросить код Telegram.");
  }

  async function finishTelegram(data, link) {
    await api(link ? "telegram-link" : "telegram", data);
    setTelegram(null);
    setTelegramPin("");
    await check();
    channel.current?.postMessage("changed");
    if (link) note("Telegram подключён.");
  }

  function reset(text) {
    sessionStorage.removeItem("pwa-seen:" + app);
    guest(text);
    channel.current?.postMessage("changed");
  }
  return (
    <div className="customer pw-account">
      <h2>Профиль</h2>
      {status === "loading" ? (
        <p>Проверяем сессию…</p>
      ) : signed ? (
        <>
          <Buyer
            version={status}
            request={(operation) => lock(() => api("buyer", { operation }))}
            expired={() => lock(check)}
            again={() => reset("Профиль подключён. Войдите повторно.")}
          />
          <Button
            loading={busy}
            onClick={() =>
              run(async () => {
                await api("logout");
                reset("Вы вышли из приложения.");
              }, "Не удалось выйти. Повторите попытку.")
            }
          >
            Выйти
          </Button>
        </>
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!challenge) return send();
            if (Date.now() >= challenge.until) return expire(true);
            run(
              () => finish(challenge.state, code),
              "Неверный или недействительный код. Попробуйте ещё раз.",
            );
          }}
        >
          {challenge ? (
            <>
              <p>Введите код из письма на {email}</p>
              <input
                autoFocus
                aria-label="Код из письма"
                required
                inputMode="numeric"
                autoComplete="one-time-code"
                pattern="[0-9]{6}"
                placeholder="000000"
                value={code}
                onChange={(e) =>
                  pin(e.target.value.replace(/\D/g, "").slice(0, 6))
                }
              />
              {expired ? (
                <p role="alert">Срок действия кода истёк.</p>
              ) : (
                <>
                  {!config.endpoint && challenge.testCode && (
                    <button
                      type="button"
                      onClick={() => pin(challenge.testCode)}
                    >
                      Тестовая почта · {challenge.testCode}
                    </button>
                  )}
                  <Button className="ui-primary" loading={busy}>
                    Подтвердить
                  </Button>
                </>
              )}
              <Button type="button" disabled={busy} onClick={send}>
                Отправить код повторно
              </Button>
              <button type="button" disabled={busy} onClick={() => guest("")}>
                Изменить почту
              </button>
            </>
          ) : (
            <>
              <p>
                Войдите или зарегистрируйтесь, чтобы видеть свои заказы и
                доступные бонусы в этом приложении.
              </p>
              <input
                required
                type="email"
                autoComplete="email"
                aria-label="Электронная почта"
                value={email}
                onChange={(e) => address(e.target.value)}
              />
              <Button className="ui-primary" loading={busy}>
                {busy ? "Отправляем…" : "Получить код"}
              </Button>
              <Button
                type="button"
                disabled={busy || !config.google}
                onClick={() =>
                  run(async () => {
                    const { next } = await api("google");
                    if (new URL(next).origin !== "https://accounts.google.com")
                      throw Error();
                    location.assign(next);
                  }, "Google недоступен.")
                }
              >
                Войти через Google
                {!config.google &&
                  !config.endpoint &&
                  " · недоступно на стенде"}
              </Button>
            </>
          )}
        </form>
      )}
      {config.telegram && status !== "loading" && (
        telegram?.link === signed ? (
          <form onSubmit={(event) => {
            event.preventDefault();
            run(() => finishTelegram({ id: telegram.id, code: telegramPin }, signed),
              "Не удалось подтвердить код Telegram. Запросите новый код.");
          }}>
            <a href={telegram.url} target="_blank" rel="noopener noreferrer">Открыть бота и получить код</a>
            <input aria-label="Код из Telegram" required inputMode="numeric"
              autoComplete="one-time-code" pattern="[0-9]{6}" value={telegramPin}
              onChange={(event) => setTelegramPin(event.target.value.replace(/\D/g, "").slice(0, 6))} />
            <Button className="ui-primary" loading={busy}>Подтвердить</Button>
            <Button type="button" disabled={busy} onClick={startTelegram}>Запросить новый код</Button>
          </form>
        ) : (
          <>
            {miniAppData && !signed && (
              <Button type="button" disabled={busy}
                onClick={() => run(() => finishTelegram({ initData: miniAppData }, false),
                  "Не удалось подтвердить вход в Mini App. Войдите по коду из Telegram.")}>
                Войти в Mini App через Telegram
              </Button>
            )}
            <Button type="button" disabled={busy} onClick={startTelegram}>
              {signed ? "Привязать Telegram для входа" : "Войти по коду из Telegram"}
            </Button>
          </>
        )
      )}
      {message && <p role="status">{message}</p>}
      {!config.endpoint && (
        <small>
          Тестовый стенд · Только @example.org · Данные синтетические
        </small>
      )}
    </div>
  );
}
