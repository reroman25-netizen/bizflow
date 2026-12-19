import { Buyer } from "../auth44/Buyer";
const demo44 = document.body.dataset.buyer === "yes";
import { createRoot } from "react-dom/client";
import { useState, useEffect } from "react";
import {
  BriefcaseBusiness,
  ShoppingBag,
  Coffee,
  Croissant,
  Flower2,
  ChevronRight,
  Check,
  ArrowLeft,
  Mail,
  LogOut,
  RefreshCw,
} from "lucide-react";
import { Sheet } from "../../components/ui/Sheet";
import { Button } from "../../components/ui/Button";
import { BUSINESS_CATEGORIES } from "../../lib/categories";
import { KZ_CITIES } from "../../lib/cities";
const spaces = {
  os: ["TIYIN OS", "Кабинет предпринимателя", BriefcaseBusiness, "#0868de"],
  app: ["TIYIN App", "Все компании в одном приложении", ShoppingBag, "#3554cb"],
  coffee: ["Tamyr Coffee", "Кофейня · Tamyr", Coffee, "#14664f", "Капучино"],
  bakery: ["Tamyr Bakery", "Пекарня · Tamyr", Croissant, "#aa511d", "Круассан"],
  studio: [
    "Forma Studio",
    "Студия цветов · Forma",
    Flower2,
    "#8f4074",
    "Весенний букет",
  ],
};
const path = (k) => "/auth43/" + k;
const key = location.pathname.split("/")[2];
const api = async (k, action, body = {}) => {
  const r = await fetch(path(k) + "/" + action, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Tiyin-CSRF": "1" },
    body: JSON.stringify(body),
  });
  if (!r.ok) throw Error();
  return r.json();
};
const locked = (fn) =>
  navigator.locks ? navigator.locks.request("login-" + key, fn) : fn();
function Logo({ id }) {
  const [, , Icon, color] = spaces[id];
  return (
    <span className="logo" style={{ background: color }}>
      <Icon />
    </span>
  );
}
function Home() {
  const [states, set] = useState({});
  useEffect(() => {
    for (const k of Object.keys(spaces))
      api(k, "check")
        .then(() => set((s) => ({ ...s, [k]: true })))
        .catch(() => {});
  }, []);
  return (
    <main>
      <b className="word">
        TIYIN <em>AUTH</em>
      </b>
      <h1>Пространства</h1>
      <p>Вход и выход действуют только в выбранном приложении.</p>
      {[
        ["Платформа", ["os", "app"]],
        ["Витрины", ["coffee", "bakery", "studio"]],
      ].map(([title, keys]) => (
        <section key={title}>
          <h3>{title}</h3>
          <article>
            {keys.map((k) => (
              <a className="row" key={k} href={path(k)}>
                <Logo id={k} />
                <div>
                  <b>{spaces[k][0]}</b>
                  <small>{spaces[k][1]}</small>
                </div>
                {states[k] ? <Check color="green" /> : <ChevronRight />}
              </a>
            ))}
          </article>
        </section>
      ))}
      <aside>
        Тестовый стенд · {demo44 ? "4.4" : "4.3A"}
        <br />
        {demo44 && (
          <>
            Покупки — demo@example.org. Пустой профиль в кофейне —
            empty@example.org.
            <br />
          </>
        )}
        Для нового аккаунта введите любое имя из латинских букв и цифр с
        @example.org. Владелец бизнеса — owner@example.org.
      </aside>
    </main>
  );
}
function Space() {
  const [title, sub, , color, product] = spaces[key];
  const [again, reauth] = useState(false);
  const [step, set] = useState("loading"),
    [email, E] = useState("demo@example.org"),
    [code, C] = useState(""),
    [challenge, T] = useState(null),
    [busy, B] = useState(false),
    [error, F] = useState(""),
    [sheet, S] = useState(false);
  const refresh = async (force = false) =>
    locked(async () => {
      try {
        let data = await api(key, "check");
        if (force || Date.parse(data.expires) - Date.now() < 300000) {
          try {
            data = await api(key, "rotate");
          } catch {
            data = await api(key, "check");
          }
        }
        set(data.status);
      } catch {
        set("guest");
      }
    });
  const run = async (fn) => {
    B(true);
    F("");
    try {
      await fn();
    } catch {
      F("Проверьте данные или запросите новый код через несколько секунд.");
    } finally {
      B(false);
    }
  };
  const finish = async (state, code) => {
    await api(key, "finish", { state, code });
    reauth(false);
    T(null);
    C("");
    S(false);
    await refresh();
  };
  useEffect(() => {
    const params = new URLSearchParams(location.search);
    if (params.has("code") || params.has("error")) {
      history.replaceState(null, "", path(key));
      set("guest");
      run(() => finish(params.get("state"), params.get("code")));
    } else refresh();
    const tick = () => {
      if (!document.hidden) refresh();
    };
    const interval = setInterval(tick, 60000);
    window.addEventListener("focus", tick);
    return () => {
      clearInterval(interval);
      window.removeEventListener("focus", tick);
    };
  }, []);
  const guest = step === "guest";
  const form = (
    <div className="id-window" style={{ "--id-blue": color }}>
      <h2>{challenge ? "Подтвердите вход" : "Вход и регистрация"}</h2>
      <form
        className="id-form"
        onSubmit={(e) => {
          e.preventDefault();
          run(async () =>
            challenge
              ? finish(challenge.state, code)
              : T(await api(key, "start", { email })),
          );
        }}
      >
        {challenge ? (
          <>
            <p>Код для {email}</p>
            <input
              required
              className="id-otp"
              inputMode="numeric"
              autoComplete="one-time-code"
              aria-label="Код из письма"
              pattern="[0-9]{6}"
              placeholder="000000"
              autoFocus
              value={code}
              onChange={(e) => C(e.target.value.replace(/\D/g, "").slice(0, 6))}
            />
            <button
              type="button"
              className="hint"
              onClick={() => C(challenge.testCode)}
            >
              Тестовая почта · {challenge.testCode}
            </button>
          </>
        ) : (
          <>
            <input
              type="email"
              required
              name="email"
              aria-label="Электронная почта"
              autoComplete="email"
              value={email}
              onChange={(e) => E(e.target.value)}
              placeholder="Электронная почта"
            />
            <small>Только тестовые адреса @example.org</small>
          </>
        )}
        <Button
          className="ui-primary"
          loading={busy}
          leftIcon={<Mail size={18} />}
        >
          {challenge ? "Подтвердить" : "Получить код"}
        </Button>
        {challenge ? (
          <button
            disabled={busy}
            type="button"
            onClick={() => {
              T(null);
              C("");
              F("");
            }}
          >
            Запросить другой код
          </button>
        ) : (
          <>
            <Button
              type="button"
              className="google"
              disabled={busy || document.body.dataset.google !== "true"}
              onClick={() =>
                run(async () =>
                  location.assign((await api(key, "google")).next),
                )
              }
            >
              Войти через Google
            </Button>
            {document.body.dataset.google !== "true" && (
              <small>Google не настроен на тестовом стенде</small>
            )}
          </>
        )}
      </form>
      {error && <p role="alert">{error}</p>}
    </div>
  );
  return (
    <main
      className={demo44 && product ? "customer" : ""}
      style={{ "--brand": color }}
    >
      <header>
        <a href="/auth43/">
          <ArrowLeft size={18} /> Пространства
        </a>
        <small>Тестовый стенд</small>
      </header>
      <div className="hero">
        <Logo id={key} />
        <h1>{title}</h1>
        <p>{sub}</p>
      </div>
      {step === "loading" ? (
        <p>Проверяем вход…</p>
      ) : guest ? (
        product ? (
          <>
            {again && (
              <p>Профиль подключён. Войдите повторно для доступа к истории.</p>
            )}
            <article className="product">
              <Logo id={key} />
              <b>{product}</b>
              <small>Гостевой просмотр</small>
            </article>
            <Button className="ui-primary" onClick={() => S(true)}>
              Войти в {title}
            </Button>
            {sheet && (
              <Sheet title={title} close={() => S(false)} busy={busy}>
                <div className="store-scroll">
                  <b style={{ color }}>{title}</b>
                  {form}
                </div>
              </Sheet>
            )}
            {!sheet && error && <p>{error}</p>}
          </>
        ) : (
          form
        )
      ) : (
        <>
          {demo44 && product ? (
            <Buyer
              version={step}
              request={(operation) =>
                locked(() => api(key, "buyer", { operation }))
              }
              again={() => {
                reauth(true);
                set("guest");
              }}
            />
          ) : (
            <article className="account">
              <Check color={color} />
              <h2>Вы вошли</h2>
              <p>
                {
                  {
                    owner: "Владелец тестового бизнеса",
                    onboarding:
                      "Аккаунт создан. Чтобы стать владельцем, зарегистрируйте бизнес.",
                    customer: "Единый профиль покупателя TIYIN App",
                    pending:
                      "Регистрация в приложении без привязки к клиентской записи",
                    registered: "Регистрация подтверждена",
                  }[step]
                }
              </p>
              {step === "onboarding" && (
                <Button onClick={() => S(true)}>Регистрация бизнеса</Button>
              )}
            </article>
          )}
          {sheet && step === "onboarding" && (
            <Sheet title="Регистрация бизнеса" close={() => S(false)}>
              <div className="store-scroll">
                <h2>Регистрация бизнеса</h2>
                <form
                  className="id-form"
                  onSubmit={(e) => {
                    e.preventDefault();
                    const data = Object.fromEntries(new FormData(e.target));
                    run(async () => {
                      await api(key, "business", data);
                      S(false);
                      await refresh();
                    });
                  }}
                >
                  <input
                    placeholder="Название компании"
                    name="name"
                    required
                    maxLength={60}
                  />
                  <select name="category">
                    {BUSINESS_CATEGORIES.map((c) => (
                      <option key={c}>{c}</option>
                    ))}
                  </select>
                  <select name="city">
                    {KZ_CITIES.map((c) => (
                      <option key={c}>{c}</option>
                    ))}
                  </select>
                  <small>
                    Только для стенда. После создания войдите заново.
                  </small>
                  <Button className="ui-primary" loading={busy}>
                    Создать тестовый бизнес
                  </Button>
                </form>
                {error}
              </div>
            </Sheet>
          )}
          <Button
            className="ui-primary"
            loading={busy}
            leftIcon={<RefreshCw size={18} />}
            onClick={() => run(() => refresh(true))}
          >
            Обновить сессию
          </Button>
          <Button
            loading={busy}
            leftIcon={<LogOut size={17} />}
            onClick={() =>
              run(() =>
                locked(async () => {
                  await api(key, "logout");
                  E("");
                  C("");
                  T(null);
                  S(false);
                  F("");
                  set("guest");
                }),
              )
            }
          >
            Выйти
          </Button>
          {error}
        </>
      )}
      <aside>
        {demo44
          ? "Тестовые данные · Только просмотр"
          : "Данные синтетические. Заказы, бонусы и платежи недоступны."}
      </aside>
    </main>
  );
}
createRoot(document.querySelector("#root")).render(
  Object.hasOwn(spaces, key) ? <Space /> : <Home />,
);
