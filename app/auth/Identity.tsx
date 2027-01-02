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
import { TelegramAuthButton } from "@/components/TelegramAuthButton";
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
  | "email"
  | "otp"
  | "recovery"
  | "telegram"
  | "google"
  | "security"
  | "mail"
  | "password";
const titles: Record<Step, string> = {
  home: "TIYIN ID",
  login: "Вход по паролю",
  email: "Электронная почта",
  otp: "Введите код",
  recovery: "Восстановить доступ",
  telegram: "Telegram",
  google: "Google",
  security: "Аккаунт и безопасность",
  mail: "Личная почта",
  password: "Изменить пароль",
};
const problem =
  "Не удалось подтвердить операцию. Повторите вход. Если способ уже связан с другим аккаунтом, используйте его для входа в тот аккаунт.";
const notice =
  "Если отправка доступна, проверьте почту. Откройте последнюю ссылку в этом браузере.";
const telegramEnabled = process.env.NEXT_PUBLIC_TIYIN_PROVIDERS?.split(",").includes("telegram");
const otpEnabled = process.env.NEXT_PUBLIC_TIYIN_EMAIL_OTP === "1";
const demo = "Интерактивное превью. Отправка данных отключена.";
export default function Identity({ security=false, shop, businessLink }: {security?:boolean;shop?:{target:string;close:()=>void;save:()=>void};businessLink?:()=>void}) {
  const [step,setStep]=useState<Step>(businessLink?"telegram":security?"security":"home");
  const [target, setTarget] = useState("");
  const [status, message] = useState("");
  const [busy, wait] = useState(false);
  const [consent, agree] = useState(false);
  const [mini, setMini] = useState(false);
  const [account, setAccount] = useState<User>();
  const [access, setAccess] = useState("");
  const [linked, setLinked] = useState(false);
  const [enrolled, setEnrolled] = useState(false);
  const [telegramIntent, setTelegramIntent] = useState<"login" | "register" | "enroll" | "unlink" | "confirm-mail">("login");
  const [pendingTelegramMail, setPendingTelegramMail] = useState("");

  const [operation, setOp] = useState<{ id: string; url: string }>();
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [remaining, count] = useState(0);
  const [attempts, record] = useState(0);
  const [until, expire] = useState(0);
  useEffect(() => {
    if (!until) return;
    const tick = () =>
      count(Math.max(0, Math.ceil((until - Date.now()) / 1000)));
    tick();
    const timer = setInterval(tick, 500);
    return () => clearInterval(timer);
  }, [until]);
  const [initial, init] = useState(false);
  function go(next: Step) {
    setStep(next);
    setOp(undefined);
    setCode("");
    message("");
    agree(false);
  }
  useEffect(() => {
    const q = new URLSearchParams(location.search);
    const dest=shop?.target || destination(location.hostname,q);
    setTarget(dest);
    if (!shop && !security && q.get("tab") === "register")
      go(otpEnabled ? "email" : "login");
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
          if(shop)shop.close();else if(!businessLink)location.replace("/auth?returnTo=/auth/security");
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
        if (telegramEnabled && data?.telegram_id) {
          const state = await fetch("/api/auth/telegram-login", {
            cache: "no-store", headers: { Authorization: "Bearer " + session.access_token },
          });
          if (state.ok) setEnrolled((await state.json()).enrolled === true);
        }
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
      if (!s || s.user.id !== account.id) shop?shop.close():location.replace("/auth");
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
  async function startBot() {
    if (!security || !access || (businessLink && linked)) return;
    const response = await fetch("/api/auth/telegram-link-code", {
      method: "POST",
      headers: { "Content-Type": "application/json", ...(await authHeader()) },
      body: JSON.stringify({
        intent: "link",
      }),
    });
    if (!response.ok) {
      message("Бот пока недоступен. Попробуйте позже.");
      return;
    }
    setOp(await response.json());
  }
  async function startTelegramLogin(intent: "login" | "register") {
    if (intent === "register" && !consent) return;
    const response = await fetch("/api/auth/telegram-login", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: intent, stage: "start", consent }),
    });
    if (!response.ok) {
      message("Вход через Telegram временно недоступен.");
      return;
    }
    setTelegramIntent(intent);
    setOp(await response.json());
  }
  function securityTelegram(intent: "enroll" | "unlink" | "confirm-mail") {
    go("telegram");
    setTelegramIntent(intent);
  }
  async function unlinkGoogle() {
    await authHeader();
    const { data, error } = await getSupabaseClient().auth.getUser();
    const user = data.user;
    if (error || !user || user.id !== account?.id) throw Error();
    const identity = user.identities?.find(item => item.provider === "google");
    if (!identity || !personal(user.email) || !user.email_confirmed_at || user.new_email) {
      message("Для отключения Google нужна подтверждённая личная почта.");
      return;
    }
    if (!confirm("Отключить вход через Google?")) return;
    const removed = await getSupabaseClient().auth.unlinkIdentity(identity);
    if (removed.error) throw removed.error;
    const current = await getSupabaseClient().auth.getUser();
    if (current.error || current.data.user?.id !== user.id) throw Error();
    setAccount(current.data.user);
    message("Google отключён.");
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
    shop?.save();
    const redirectTo = begin({
      kind: security ? "google-link" : "google",
      target: security && !shop ? "/auth/security" : target,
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
  async function requestCode() {
    if (!consent || !otpEnabled || Date.now() < until) return;
    const address = email.trim().toLowerCase();
    if (!personal(address)) {
      message("Укажите личную почту.");
      return;
    }
    const { error } = await getSupabaseClient().auth.signInWithOtp({
      email: address,
      options: { shouldCreateUser: true },
    });
    if (
      error &&
      error.status !== 429 &&
      (!error.status || error.status >= 500)
    ) {
      message(
        "Не удалось отправить письмо. Проверьте соединение и повторите позже.",
      );
      return;
    }
    setEmail(address);
    setStep("otp");
    setCode("");
    if (!error) record(0);
    count(60);
    expire(Date.now() + 60000);
    if (error)
      message(
        "Если письмо не пришло, проверьте папку «Спам» или повторите запрос позже.",
      );
  }
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fields = new FormData(e.currentTarget);
    const password = String(fields.get("password") || "");
    const address = email.trim().toLowerCase();
    void run(async () => {
      const db = getSupabaseClient(),
        auth = db.auth;
      if (!security && step === "telegram" && operation && telegramEnabled) {
        const response = await fetch("/api/auth/telegram-login", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ stage: "finish", action: telegramIntent, id: operation.id, code: fields.get("code"), consent }),
        });
        const result = await response.json();
        if (!response.ok) { message(result.error || problem); return; }
        const session = await auth.setSession({ access_token: result.access_token, refresh_token: result.refresh_token });
        if (session.error || session.data.user?.id !== result.user_id) throw Error();
        if (shop) shop.close(); else location.replace(target);
        return;
      }
      if (security && step === "telegram" && operation) {
        const response = await fetch("/api/auth/telegram", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            ...(await authHeader()),
          },
          body: JSON.stringify({
            mode: "bot",
            id: operation.id,
            action: businessLink || !telegramEnabled ? "link" : telegramIntent,
            email: pendingTelegramMail || undefined,
            code: fields.get("code"),
          }),
        });
        const result = await response.json();
        if (!response.ok) {
          message(result.error || problem);
          return;
        }
        if (telegramIntent === "confirm-mail" && !businessLink) {
          setPendingTelegramMail("");
          go("security");
          message("Telegram подтверждён. Теперь откройте ссылку в письме на личной почте.");
        } else if(businessLink)businessLink();else location.reload();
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
          target: shop?.target || "/auth/security",
          email: address,
        });
        const { error } = await auth.updateUser(
          { email: address },
          { emailRedirectTo: redirect },
        );
        if (error) throw error;
        if (telegramEnabled && enrolled && !hasMail) {
          setPendingTelegramMail(address);
          securityTelegram("confirm-mail");
          message("Сначала подтвердите Telegram, затем откройте ссылку из письма на новой почте.");
          return;
        }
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
      if (step === "email") return requestCode();
      if (step === "otp") {
        if (!otpEnabled || !consent || attempts >= 5 || !/^\d{6}$/.test(code))
          return;
        const { data, error } = await auth.verifyOtp({
          email: address,
          token: code,
          type: "email",
        });
        setCode("");
        if (error || !data.session) {
          if (error?.status === 429) {
            record(5);
            message("Слишком много попыток. Попробуйте позднее.");
            return;
          }
          if (error && (!error.status || error.status >= 500)) {
            message("Проверьте соединение и попробуйте снова.");
            return;
          }
          record((n) => n + 1);
          message(
            attempts >= 4
              ? "Запросите новый код."
              : "Код не подходит или устарел. Введите последний код из письма.",
          );
          return;
        }
        if (
          !data.user?.email_confirmed_at ||
          data.user.is_anonymous ||
          data.user.email?.toLowerCase() !== address ||
          data.session.user.id !== data.user.id
        ) {
          await auth.signOut({ scope: "local" });
          throw Error();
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
      if (
        !user ||
        user.is_anonymous ||
        user.email?.toLowerCase() !== address ||
        !user.email_confirmed_at
      )
        throw Error();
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
      if(shop)shop.close();else location.replace(target);
    });
  }
  const back = () =>
    go(security ? "security" : step === "otp" ? "email" : "home");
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
    <main className={shop||businessLink?"id-screen shop-identity":"id-screen ui-screen"}>
      <section className="id-window">
        {!(shop||businessLink)?<header>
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
        </header>: !active && !businessLink && <button className="flex gap-2 items-center" disabled={busy} onClick={back}><ArrowLeft size={16}/> Назад</button>}
        {!(shop||businessLink) && <div className="id-emblem">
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
        </div>}
        {(!shop||!active)&&!businessLink&&<h1>{titles[step]}</h1>}

        {!initial ? (
          <p>Загрузка…</p>
        ) : (
          <>
            {step === "home" && (
              <>
                {!shop && <p className="id-caption">Один аккаунт для покупок и бизнеса</p>}
                {shop && <h1>Вход и регистрация</h1>}
                <details className="id-caption">
                  <summary>Не удаётся войти в старый аккаунт?</summary>
                  Если у вас нет подтверждённой почты или подключённого Google,
                  не создавайте новый аккаунт. Напишите в{" "}
                  <a href="mailto:support@tiyin.kz">поддержку TIYIN</a> для
                  восстановления доступа.
                </details>
                {serviceClient() && !mini && (
                  <button
                    className="ui-primary w-full mb-3"
                    disabled={busy}

                    onClick={() =>
                      (shop?.save(), startOAuth(target)).catch(() =>
                        message("Не удалось начать единый вход."),
                      )
                    }
                  >
                    Войти через id.tiyin.kz
                  </button>
                )}
                <div className="id-list">
                  {row(<b>G</b>, "Продолжить через Google", () => go("google"))}
                  {telegramEnabled && row(<Send />, "Продолжить через Telegram", () => go("telegram"))}
                  {row(<Mail />, shop?"Электронная почта":"Продолжить по электронной почте", () =>
                    go(otpEnabled ? "email" : "login"),
                  )}
                </div>
                {otpEnabled && (
                  <button className="id-action" onClick={() => go("login")}>
                    Войти по паролю
                  </button>
                )}
              </>
            )}
            {step === "security" && (account || preview) && (
              <>
                <div className="id-list">
                  {row(
                    <Mail />,
                    "Электронная почта",
                    () =>
                      (!telegramEnabled || !enrolled) && account?.email
                        ?.toLowerCase()
                        .endsWith("@telegram.tiyin.kz")
                        ? message(
                            "Не выходите из аккаунта. Обратитесь в поддержку TIYIN для подтверждения личной почты. Не создавайте новый аккаунт.",
                          )
                        : go("mail"),
                    account?.email?.toLowerCase().endsWith("@telegram.tiyin.kz")
                      ? "Требуется подтверждение личной почты"
                      : account?.new_email
                        ? "Ожидает подтверждения"
                        : hasMail
                          ? account?.email
                          : "Подключить личную почту",
                  )}

                  {row(
                    <b>G</b>,
                    "Google",
                    () => google && telegramEnabled ? void run(unlinkGoogle) : go("google"),
                    google ? (telegramEnabled ? "Подключён · Отключить" : "Подключён") : "Привязать",
                    !!google && !telegramEnabled,
                  )}
                  {telegramEnabled && row(<Send />, "Telegram", () => securityTelegram(enrolled ? "unlink" : "enroll"),
                    enrolled ? "Подключён · Отключить" : linked ? "Уведомления подключены · Подтвердить вход" : "Привязать")}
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
                      shop?shop.close():location.replace("/auth");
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
                      shop?shop.close():location.replace("/auth");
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
                      : "Используйте подтверждённую почту вашего TIYIN ID. Для другого адреса подключите Google в настройках."}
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
            {telegramEnabled && !businessLink && telegram && (
              <div className="id-form">
                {security ? <p>{telegramIntent === "unlink" ? "Отключение Telegram требует нового подтверждения и личной почты."
                  : "Подтвердите текущую операцию кодом из бота TIYIN ID."}</p> :
                  <p>Войдите в существующий аккаунт. Регистрация нужна только если у вас ещё нет TIYIN ID.</p>}
                {!security && terms}
                {!operation ? <>
                  <button className="ui-primary" disabled={busy || (security && !access)} onClick={() =>
                    run(security ? startBot : () => startTelegramLogin("login"))}>{security ? "Получить код подтверждения" : "Получить код входа"}</button>
                  {!security && process.env.NEXT_PUBLIC_TIYIN_TELEGRAM_REGISTRATION === "1" && <button type="button"
                    className="id-action" disabled={busy || !consent} onClick={() => run(() => startTelegramLogin("register"))}>Создать TIYIN ID через Telegram</button>}
                </> : <>
                  <a className="ui-primary" href={operation.url} target="_blank" rel="noreferrer">Открыть бота</a>
                  <form onSubmit={submit}>
                    <input name="code" aria-label="Код Telegram" pattern="[0-9]{6}" inputMode="numeric"
                      autoComplete="one-time-code" placeholder="6 цифр из Telegram" required />
                    <button className="ui-primary" disabled={busy}>Подтвердить</button>
                  </form>
                </>}
              </div>
            )}
            {businessLink && security && telegram && (
              <div className="id-form">
                <p>
                  Подключите Telegram к текущему аккаунту для уведомлений о
                  заказах.
                </p>
                {!operation ? (
                  <>
                    <button className="ui-primary" disabled={busy || !access || linked} onClick={() => run(startBot)}>
                      Получить код привязки у бота
                    </button>
                    {!preview && access && !linked && (
                      <TelegramAuthButton
                        key={String(mini)}
                        action="link"
                        accessToken={access}
                        onSuccess={()=>businessLink?businessLink():location.reload()}
                        onError={message}
                      />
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
                  {step === "mail" && (
                    <p>
                      Подтвердите старый и новый адреса. Если нет доступа к
                      старому адресу, сохраните текущий вход и обратитесь в
                      поддержку.
                    </p>
                  )}
                  {step === "otp" ? (
                    <>
                      <p className="id-caption">
                        Код из 6 цифр для <strong>{email}</strong>
                      </p>
                      <input
                        className="id-otp"
                        type="text"
                        inputMode="numeric"
                        autoComplete="one-time-code"
                        aria-label="Код из письма"
                        autoFocus
                        required
                        pattern="[0-9]{6}"
                        placeholder="000000"
                        disabled={busy || attempts >= 5}
                        value={code}
                        onChange={(e) =>
                          setCode(e.target.value.replace(/\D/g, "").slice(0, 6))
                        }
                        onPaste={(e) => {
                          const value = e.clipboardData
                            .getData("text")
                            .replace(/\D/g, "");
                          if (value.length === 6) {
                            e.preventDefault();
                            setCode(value);
                          }
                        }}
                      />
                    </>
                  ) : step !== "password" ? (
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
                  {step !== "recovery" &&
                    step !== "mail" &&
                    step !== "email" &&
                    step !== "otp" && (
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
                  {step === "email" && terms}
                  <button
                    type="submit"
                    className="ui-primary"
                    disabled={
                      busy ||
                      (step === "email" && (!consent || remaining > 0)) ||
                      (step === "otp" && (code.length !== 6 || attempts >= 5))
                    }
                  >
                    {busy
                      ? "Подождите…"
                      : step === "login"
                        ? "Войти"
                        : step === "email"
                          ? remaining
                            ? `Повторить через ${remaining} с`
                            : "Получить код"
                          : step === "otp"
                            ? "Подтвердить код"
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
                {step === "otp" && (
                  <button
                    className="id-action"
                    disabled={busy || remaining > 0}
                    onClick={() => run(requestCode)}
                  >
                    {remaining
                      ? `Отправить снова через ${remaining} с`
                      : "Отправить код снова"}
                  </button>
                )}
                {!security && otpEnabled && (
                  <button
                    disabled={busy}
                    className="id-action"
                    onClick={() => go(step === "email" ? "login" : "email")}
                  >
                    {step === "email"
                      ? "Войти по паролю"
                      : step === "otp"
                        ? "Изменить адрес"
                        : "Получить код на почту"}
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
