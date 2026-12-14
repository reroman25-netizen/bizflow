"use client";
import { serviceClient, startOAuth } from "@/lib/identityOAuth";
import { useEffect, useState, type FormEvent } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronRight,
  KeyRound,
  Mail,
  Send,
  ShieldCheck,
} from "lucide-react";
import { LegalConsentCheckbox } from "@/components/LegalConsentCheckbox";
import {
  TelegramAuthButton,
  type TelegramAuthResult,
} from "@/components/TelegramAuthButton";
import { getSupabaseClient } from "@/lib/supabaseClient";
import {
  begin,
  personal,
  preview,
  googleReady,
  googleLinkReady,
} from "@/lib/identityFlow";
import { destination } from "@/lib/identityDestination";
import type { User } from "@supabase/supabase-js";
import "./identity.css";

type Step =
  | "home"
  | "login"
  | "register"
  | "recovery"
  | "telegram"
  | "google"
  | "security"
  | "mail"
  | "password";
const titles: Record<Step, string> = {
  home: "TIYIN ID",
  login: "Вход по почте",
  register: "Создать TIYIN ID",
  recovery: "Восстановить доступ",
  telegram: "Telegram",
  google: "Google",
  security: "TIYIN ID и безопасность",
  mail: "Личная почта",
  password: "Изменить пароль",
};
const problem =
  "Не удалось подтвердить операцию. Повторите вход. Если способ уже связан с другим аккаунтом, используйте его для входа в тот аккаунт.";
const notice =
  "Если отправка доступна, проверьте почту. Откройте последнюю ссылку в этом браузере.";
const demo = "Интерактивное превью. Отправка данных отключена.";
export default function Identity({ security = false }: { security?: boolean }) {
  const [step, setStep] = useState<Step>(security ? "security" : "home");
  const [target, setTarget] = useState("");
  const [status, message] = useState("");
  const [busy, wait] = useState(false);
  const [consent, agree] = useState(false);
  const [mini, setMini] = useState(false);
  const [account, setAccount] = useState<User>();
  const [access, setAccess] = useState("");
  const [linked, setLinked] = useState(false);
  const [creating, create] = useState(false);
  const [operation, setOp] = useState<{ id: string; url: string }>();
  const [email, setEmail] = useState("");
  const [initial, init] = useState(false);
  function go(next: Step) {
    setStep(next);
    message("");
    agree(false);
    create(false);
    setOp(undefined);
  }
  useEffect(() => {
    const q = new URLSearchParams(location.search);
    const dest = destination(location.hostname, q);
    setTarget(dest);
    if (!security && q.get("tab") === "register") go("register");
    const detect = () => {
      if (
        (window as unknown as { Telegram?: { WebApp?: { initData?: string } } })
          .Telegram?.WebApp?.initData
      )
        setMini(true);
    };
    detect();
    window.addEventListener("tiyin-telegram-ready", detect);
    const interval = setInterval(detect, 400);
    const timeout = setTimeout(() => clearInterval(interval), 15000);
    if (security && !preview) {
      (async () => {
        const db = getSupabaseClient();
        const {
          data: { user },
        } = await db.auth.getUser();
        if (!user || user.is_anonymous) {
          location.replace("/auth?returnTo=/auth/security");
          return;
        }
        const { data, error } = await db
          .from("profiles")
          .select("telegram_id")
          .eq("id", user.id)
          .maybeSingle();
        if (error) throw error;
        const session = (await db.auth.getSession()).data.session;
        if (session?.user.id !== user.id) throw Error();
        setAccess(session.access_token);
        setLinked(!!data?.telegram_id);
        setAccount(user);
      })()
        .catch(() =>
          message("Не удалось проверить способы входа. Обновите страницу."),
        )
        .finally(() => init(true));
    } else init(true);
    return () => {
      window.removeEventListener("tiyin-telegram-ready", detect);
      clearInterval(interval);
      clearTimeout(timeout);
    };
  }, [security]);
  useEffect(() => {
    if (!account) return;
    const { data } = getSupabaseClient().auth.onAuthStateChange((_event, s) => {
      if (!s || s.user.id !== account.id) location.replace("/auth");
      else setAccess(s.access_token);
    });
    return () => data.subscription.unsubscribe();
  }, [account]);
  const google = account?.identities?.some((i) => i.provider === "google");
  const hasMail = personal(account?.email) && !!account?.email_confirmed_at;
  async function run(fn: () => Promise<void>) {
    if (busy) return;
    if (preview) {
      message("Это превью. Вводить реальные данные не нужно.");
      return;
    }
    wait(true);
    message("");
    try {
      await fn();
    } catch {
      message(problem);
    } finally {
      wait(false);
    }
  }
  async function authHeader(): Promise<Record<string, string>> {
    if (!security) return {};
    const db = getSupabaseClient();
    const {
      data: { session },
    } = await db.auth.getSession();
    if (!account || !session || session.user.id !== account.id) throw Error();
    return { Authorization: "Bearer " + session.access_token };
  }
  async function finishTelegram(result: TelegramAuthResult) {
    if (result.needs_choice) {
      go("telegram");
      create(true);
      message(
        "Telegram пока не подключён. Если у вас уже есть TIYIN ID, войдите привычным способом и подключите Telegram в настройках.",
      );
      return;
    }
    if (security) {
      location.reload();
      return;
    }
    if (!result.token_hash) throw Error();
    const { data, error } = await getSupabaseClient().auth.verifyOtp({
      type: "magiclink",
      token_hash: result.token_hash,
    });
    if (error || !data.session) throw Error();
    location.replace(target);
  }
  async function startBot() {
    const response = await fetch("/api/auth/telegram-link-code", {
      method: "POST",
      headers: { "Content-Type": "application/json", ...(await authHeader()) },
      body: JSON.stringify({
        intent: security ? "link" : creating ? "register" : "login",
      }),
    });
    if (!response.ok) {
      message("Бот пока недоступен. Попробуйте позже.");
      return;
    }
    setOp(await response.json());
  }
  async function googleLogin() {
    if (
      mini ||
      (window.Telegram?.WebApp &&
        "initData" in window.Telegram.WebApp &&
        window.Telegram.WebApp.initData)
    ) {
      message("Откройте этот сервис в Safari или Chrome и начните вход там.");
      return;
    }
    if (security ? !googleLinkReady : !googleReady) {
      message(
        "Подключение Google ожидает проверки настроек. Выберите другой способ.",
      );
      return;
    }
    const redirectTo = begin({
      kind: security ? "google-link" : "google",
      target: security ? "/auth/security" : target,
      actor: account?.id,
    });
    const auth = getSupabaseClient().auth;
    if (security) {
      await authHeader();
      const { error } = await auth.linkIdentity({
        provider: "google",
        options: { redirectTo, queryParams: { prompt: "select_account" } },
      });
      if (error) throw error;
    } else {
      const { error } = await auth.signInWithOAuth({
        provider: "google",
        options: { redirectTo, queryParams: { prompt: "select_account" } },
      });
      if (error) throw error;
    }
  }
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fields = new FormData(e.currentTarget);
    const password = String(fields.get("password") || "");
    const address = email.trim().toLowerCase();
    void run(async () => {
      const db = getSupabaseClient(),
        auth = db.auth;
      if (step === "telegram" && operation) {
        const response = await fetch("/api/auth/telegram", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            ...(await authHeader()),
          },
          body: JSON.stringify({
            mode: "bot",
            id: operation.id,
            action: security ? "link" : "login",
            allowCreate: creating,
            consent,
            code: fields.get("code"),
          }),
        });
        const result = await response.json();
        if (!response.ok) {
          message(result.error || problem);
          return;
        }
        await finishTelegram(result);
        return;
      }
      if (step === "password") {
        await authHeader();
        const current = String(fields.get("current") || "");
        if (!account?.email) throw Error();
        const checked = await auth.signInWithPassword({
          email: account.email,
          password: current,
        });
        if (checked.error || checked.data.user.id !== account.id) {
          message("Проверьте текущий пароль или восстановите доступ по почте.");
          return;
        }
        const { error } = await auth.updateUser({
          password,
          current_password: current,
        });
        if (error) {
          message("Проверьте текущий пароль или восстановите доступ по почте.");
          return;
        }
        const logout = await auth.signOut({ scope: "others" });
        if (logout.error) {
          message("Пароль изменён. Проверьте завершение других сеансов.");
          return;
        }
        go("security");
        message("Пароль изменён.");
        return;
      }
      if (!personal(address)) {
        message("Укажите личную почту.");
        return;
      }
      if (step === "mail") {
        await authHeader();
        const redirect = begin({
          kind: "mail",
          actor: account?.id,
          target: "/auth/security",
          email: address,
        });
        const { error } = await auth.updateUser(
          { email: address },
          { emailRedirectTo: redirect },
        );
        if (error) throw error;
        message(
          notice +
            " Подтвердите оба адреса, если это требуется. Затем установите пароль через восстановление доступа.",
        );
        return;
      }
      if (step === "recovery") {
        await auth.resetPasswordForEmail(address, {
          redirectTo: begin({ kind: "recovery", target, email: address }),
        });
        message(notice);
        return;
      }
      if (step === "register") {
        if (!consent) return;
        const { data, error } = await auth.signUp({
          email: address,
          password,
          options: {
            emailRedirectTo: begin({ kind: "signup", target, email: address }),
            data: { full_name: String(fields.get("name") || "").trim() },
          },
        });
        if (error?.code === "weak_password") {
          message("Выберите более надёжный пароль.");
          return;
        }
        if (!data.session || error) {
          message(notice + " Если аккаунт уже есть, войдите с ним.");
          return;
        }
      } else {
        const { error } = await auth.signInWithPassword({
          email: address,
          password,
        });
        if (error) {
          message("Не удалось войти. Проверьте почту и пароль.");
          return;
        }
      }
      const {
        data: { user },
      } = await auth.getUser();
      if (!user || user.is_anonymous) throw Error();
      const { data: prof, error: read } = await db
        .from("profiles")
        .select("id")
        .eq("id", user.id)
        .maybeSingle();
      if (read) throw read;
      if (!prof) {
        const { error } = await db.from("profiles").insert({
          id: user.id,
          email: user.email,
          role: "client",
          full_name: user.user_metadata?.full_name || "",
        });
        if (error && error.code !== "23505") throw error;
      }
      location.replace(target);
    });
  }
  const back = () => go(security ? "security" : "home");
  const row = (
    icon: React.ReactNode,
    text: string,
    action: () => void,
    hint?: string,
    done = false,
  ) => (
    <button
      type="button"
      disabled={busy || done}
      className="id-row"
      onClick={action}
    >
      <span>{icon}</span>
      <span>
        {text}
        {hint && <small>{hint}</small>}
      </span>
      {done ? <Check /> : <ChevronRight />}
    </button>
  );
  const terms = (
    <LegalConsentCheckbox checked={consent} onChange={agree} mode="client" />
  );
  const active = step === "home" || step === "security";
  const telegram = step === "telegram";
  const recovery = () => {
    setEmail(hasMail ? account!.email! : "");
    go("recovery");
  };
  return (
    <main className="id-screen ui-screen">
      <section className="id-window">
        <header>
          {active ? (
            <a
              href={target === "/auth/security" ? "/" : target || "/"}
              aria-label="Вернуться"
            >
              <ArrowLeft />
            </a>
          ) : (
            <button disabled={busy} aria-label="Назад" onClick={back}>
              <ArrowLeft />
            </button>
          )}
          <span>TIYIN</span>
          <ShieldCheck />
        </header>
        <div className="id-emblem">
          {security ? (
            <ShieldCheck />
          ) : telegram ? (
            <Send />
          ) : step === "home" ? (
            <span>iD</span>
          ) : step === "recovery" || step === "password" ? (
            <KeyRound />
          ) : step === "google" ? (
            <b>G</b>
          ) : (
            <Mail />
          )}
        </div>
        <h1>{titles[step]}</h1>

        {!initial ? (
          <p>Загрузка…</p>
        ) : (
          <>
            {step === "home" && (
              <>
                <p className="id-caption">Один аккаунт для покупок и бизнеса</p>
                {serviceClient() && !mini && (
                  <button
                    className="ui-primary w-full mb-3"
                    disabled={busy}
                    onClick={() =>
                      startOAuth(target).catch(() =>
                        message("Не удалось начать единый вход."),
                      )
                    }
                  >
                    Войти через id.tiyin.kz
                  </button>
                )}
                <div className="id-list">
                  {row(<Send />, "Продолжить через Telegram", () =>
                    go("telegram"),
                  )}
                  {row(<b>G</b>, "Продолжить через Google", () => go("google"))}
                  {row(<Mail />, "Продолжить по электронной почте", () =>
                    go("login"),
                  )}
                </div>
                <button className="id-action" onClick={() => go("register")}>
                  Создать TIYIN ID
                </button>
              </>
            )}
            {step === "security" && (account || preview) && (
              <>
                <div className="id-list">
                  {row(
                    <Mail />,
                    "Электронная почта",
                    () => go("mail"),
                    account?.new_email
                      ? "Ожидает подтверждения"
                      : hasMail
                        ? account?.email
                        : "Подключить личную почту",
                  )}
                  {row(
                    <Send />,
                    "Telegram",
                    () => go("telegram"),
                    linked ? "Подключён" : "Подключить",
                    linked,
                  )}
                  {row(
                    <b>G</b>,
                    "Google",
                    () => go("google"),
                    google ? "Подключён" : "Подключить",
                    !!google,
                  )}
                  {hasMail &&
                    row(<KeyRound />, "Изменить пароль", () => go("password"))}
                  {hasMail &&
                    row(
                      <Mail />,
                      "Установить или восстановить пароль",
                      recovery,
                    )}
                </div>
                <button
                  className="id-action"
                  onClick={() =>
                    run(async () => {
                      const { error } = await getSupabaseClient().auth.signOut({
                        scope: "local",
                      });
                      if (error) throw error;
                      location.replace("/auth");
                    })
                  }
                >
                  Выйти на этом устройстве
                </button>
                <button
                  className="id-action"
                  onClick={() =>
                    run(async () => {
                      if (!confirm("Завершить все сеансы TIYIN ID?")) return;
                      const { error } = await getSupabaseClient().auth.signOut({
                        scope: "global",
                      });
                      if (error) throw error;
                      location.replace("/auth");
                    })
                  }
                >
                  Выйти на всех устройствах
                </button>
              </>
            )}
            {step === "google" && (
              <div className="id-form">
                <p>
                  {mini
                    ? "Для входа через Google откройте сервис в Safari или Chrome."
                    : security
                      ? "Подключайте только собственный аккаунт Google."
                      : "Если у вас уже есть TIYIN ID, подключите Google в его настройках."}
                </p>
                {!security && terms}
                <button
                  disabled={busy || mini || (!security && !consent)}
                  className="ui-primary"
                  onClick={() => run(googleLogin)}
                >
                  {security ? "Подключить Google" : "Продолжить через Google"}
                </button>
              </div>
            )}
            {telegram && (
              <div className="id-form">
                <p>
                  {security
                    ? "Подтвердите подключение своего Telegram."
                    : creating
                      ? "Создавайте новый аккаунт, только если у вас ещё нет TIYIN ID."
                      : "Получите код в личном чате с ботом и вернитесь в это окно."}
                </p>
                {creating && terms}
                {!operation ? (
                  <>
                    <button
                      className="ui-primary"
                      disabled={busy || (creating && !consent)}
                      onClick={() => run(startBot)}
                    >
                      Получить код у бота
                    </button>
                    {!preview &&
                      (!security || access) &&
                      (!creating || consent) && (
                        <TelegramAuthButton
                          key={String(mini) + String(creating)}
                          action={security ? "link" : "login"}
                          allowCreate={creating && consent}
                          accessToken={access}
                          onSuccess={finishTelegram}
                          onError={message}
                        />
                      )}
                    {!security && (
                      <button
                        className="id-action"
                        onClick={() => {
                          create(!creating);
                          agree(false);
                        }}
                      >
                        {creating
                          ? "У меня есть TIYIN ID"
                          : "Создать TIYIN ID через Telegram"}
                      </button>
                    )}
                  </>
                ) : (
                  <>
                    <a
                      className="ui-primary"
                      target="_blank"
                      rel="noreferrer"
                      href={operation.url}
                    >
                      Открыть бота
                    </a>
                    <form onSubmit={submit}>
                      <input
                        name="code"
                        pattern="[0-9]{6}"
                        inputMode="numeric"
                        autoComplete="one-time-code"
                        placeholder="6 цифр из Telegram"
                        required
                      />
                      <button className="ui-primary" disabled={busy}>
                        Подтвердить
                      </button>
                    </form>
                    <button
                      className="id-action"
                      disabled={busy}
                      onClick={() => run(startBot)}
                    >
                      Запросить заново
                    </button>
                  </>
                )}
              </div>
            )}
            {!active && !telegram && step !== "google" && (
              <>
                <form onSubmit={submit} className="id-form">
                  {step === "register" && (
                    <input
                      name="name"
                      placeholder="Ваше имя"
                      autoComplete="name"
                      maxLength={100}
                      required
                    />
                  )}
                  {step === "mail" && (
                    <p>
                      Подтвердите старый и новый адреса. Если нет доступа к
                      старому адресу, сохраните текущий вход и обратитесь в
                      поддержку.
                    </p>
                  )}
                  {step !== "password" ? (
                    <input
                      type="email"
                      name="email"
                      placeholder="Электронная почта"
                      autoComplete="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      required
                    />
                  ) : (
                    <input
                      type="password"
                      name="current"
                      placeholder="Текущий пароль"
                      autoComplete="current-password"
                      required
                    />
                  )}
                  {step !== "recovery" && step !== "mail" && (
                    <input
                      type="password"
                      name="password"
                      placeholder={
                        step === "login" ? "Пароль" : "Пароль от 10 символов"
                      }
                      minLength={step === "login" ? 6 : 10}
                      autoComplete={
                        step === "login" ? "current-password" : "new-password"
                      }
                      required
                    />
                  )}
                  {step === "register" && terms}
                  <button
                    type="submit"
                    className="ui-primary"
                    disabled={busy || (step === "register" && !consent)}
                  >
                    {busy
                      ? "Подождите…"
                      : step === "login"
                        ? "Войти"
                        : step === "register"
                          ? "Создать TIYIN ID"
                          : step === "password"
                            ? "Сохранить пароль"
                            : "Отправить письмо"}
                    <ArrowRight size={18} />
                  </button>
                </form>
                {step === "login" && (
                  <button className="id-action" onClick={recovery}>
                    Забыли пароль?
                  </button>
                )}
                {!security && (
                  <button
                    className="id-action"
                    onClick={() => go(step === "login" ? "register" : "login")}
                  >
                    {step === "login"
                      ? "Создать TIYIN ID"
                      : "Уже есть TIYIN ID? Войти"}
                  </button>
                )}
              </>
            )}
          </>
        )}
        {status && (
          <p role="status" className="id-feedback">
            {status}
          </p>
        )}
        {initial && preview && <p className="id-caption">{demo}</p>}
        <footer>
          <a href="/terms">Условия</a>
          <a href="/privacy">Конфиденциальность</a>
        </footer>
      </section>
    </main>
  );
}
