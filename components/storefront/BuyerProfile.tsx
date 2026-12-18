import { useState, type ReactNode } from "react";
import type { User } from "@supabase/supabase-js";
import {
  UserRound,
  ChevronRight,
  ReceiptText,
  MapPin,
  ShieldCheck,
  MessageCircle,
  LogOut,
  Gift,
} from "lucide-react";
import { getSupabaseClient } from "@/lib/supabaseClient";
import { formatKZT } from "@/lib/format";
import { Sheet } from "../ui/Sheet";
import { feedback } from "../ui/interaction";
import "./buyer.css";

type Props = {
  buyer: User | null;
  name: string;
  company: string;
  orders: () => void;
  contact: () => void;
  auth: (mode: "login" | "security") => void;
  balance: number;
  enabled: boolean;
  percent: number;
  limit: number;
  loading: boolean;
  error: boolean;
  retry: () => void;
  transactions: {
    id: string;
    amount: number;
    created_at: string;
    balance_after: number;
  }[];
  address: string;
  setAddress: (v: string) => void;
  setName: (v: string) => void;
};
export default function BuyerProfile(p: Props) {
  const [panel, open] = useState<
    "Мои бонусы" | "Личные данные" | "Адрес доставки" | null
  >(null);
  const [error, message] = useState(""),
    [busy, setBusy] = useState(false);
  const mail = p.buyer?.email?.replace(/.*@telegram\.tiyin\.kz$/i, "");
  const name = p.name || String(p.buyer?.user_metadata?.full_name || "");
  const row = (icon: ReactNode, text: string, fn: () => void) => (
    <button
      onClick={() => {
        message("");
        feedback();
        fn();
      }}
    >
      {icon}
      <span>{text}</span>
      <ChevronRight size={17} />
    </button>
  );
  async function save(value?: string) {
    if (busy || !p.buyer) return;
    setBusy(true);
    message("");
    try {
      const db = getSupabaseClient();
      if (value === undefined) {
        const { error } = await db.auth.signOut({ scope: "local" });
        if (error) throw error;
      } else {
        const { error } = await db
          .from("profiles")
          .update({ full_name: value })
          .eq("id", p.buyer.id)
          .select("id")
          .single();
        if (error) throw error;
        p.setName(value);
        open(null);
      }
    } catch {
      message("Не удалось выполнить действие. Попробуйте ещё раз.");
    } finally {
      setBusy(false);
    }
  }
  const conditions = (
    <small>
      Кэшбэк {p.percent}% · Оплата бонусами до {p.limit}%
    </small>
  );
  return (
    <div className="buyer">
      <div className="buyer-heading">
        <div className="buyer-avatar">
          {name ? name[0].toUpperCase() : <UserRound size={36} />}
        </div>
        <h1>{p.buyer ? name || "Мой профиль" : "Добро пожаловать!"}</h1>
        {p.buyer ? (
          <p>{mail}</p>
        ) : (
          <>
            <p>
              Войдите, чтобы получать бонусы и видеть историю покупок в «
              {p.company}».
            </p>
            <button className="buyer-cta" onClick={() => p.auth("login")}>
              Войти или зарегистрироваться
            </button>
          </>
        )}
      </div>
      {p.buyer &&
        (p.error ? (
          <button onClick={p.retry}>Обновить баланс</button>
        ) : (
          p.enabled && (
            <button
              className="buyer-balance"
              onClick={() => {
                p.retry();
                open("Мои бонусы");
              }}
            >
              <span className="flex items-center gap-2">
                <Gift size={17} /> Мои бонусы{" "}
                <ChevronRight className="ml-auto" size={17} />
              </span>
              <strong>{p.loading ? "…" : formatKZT(p.balance)}</strong>
              {conditions}
            </button>
          )
        ))}
      <section>
        {row(<ReceiptText />, "Мои заказы", p.orders)}
        {p.buyer && (
          <>
            {row(<UserRound />, "Личные данные", () => open("Личные данные"))}
            {row(<MapPin />, "Адрес доставки", () => open("Адрес доставки"))}
            {row(<ShieldCheck />, "Безопасность", () => p.auth("security"))}
          </>
        )}
      </section>
      <section>
        {row(<MessageCircle />, "Связаться с магазином", p.contact)}
      </section>
      {p.buyer && (
        <button
          className="mx-auto flex gap-2 items-center text-red-600 p-3"
          disabled={busy}
          onClick={() => save()}
        >
          <LogOut size={17} /> Выйти из аккаунта
        </button>
      )}
      {error && !panel && <p role="alert">{error}</p>}
      {panel && (
        <Sheet title={panel} close={() => open(null)} busy={busy}>
          <div className="buyer-detail">
            <h2>{panel}</h2>
            {panel === "Мои бонусы" ? (
              p.error ? (
                <button onClick={p.retry}>Повторить загрузку</button>
              ) : p.loading ? (
                "Загрузка…"
              ) : (
                <>
                  <strong>{formatKZT(p.balance)}</strong>
                  {conditions}
                  <h3 className="font-semibold mt-5 mb-2">
                    Последние операции
                  </h3>
                  {!p.transactions.length && <p>Операций пока нет</p>}
                  {p.transactions.map((t) => (
                    <div
                      key={t.id}
                      className="flex justify-between items-center py-3 border-t border-slate-100"
                    >
                      <div>
                        {t.amount >= 0 ? "Начисление" : "Списание"}
                        <small>
                          {new Date(t.created_at).toLocaleDateString("ru-RU")}
                        </small>
                      </div>
                      <b className={t.amount >= 0 ? "text-emerald-700" : ""}>
                        {t.amount >= 0 ? "+" : "−"}
                        {formatKZT(Math.abs(t.amount))}
                      </b>
                    </div>
                  ))}
                </>
              )
            ) : (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const v = String(
                    new FormData(e.currentTarget).get("value"),
                  ).trim();
                  if (panel === "Адрес доставки") {
                    p.setAddress(v);
                    open(null);
                  } else if (v) void save(v);
                }}
              >
                <label>
                  {panel === "Личные данные"
                    ? "Имя в TIYIN ID"
                    : "Для текущего оформления"}
                  <input
                    name="value"
                    required={panel === "Личные данные"}
                    maxLength={panel === "Личные данные" ? 80 : 250}
                    defaultValue={panel === "Личные данные" ? name : p.address}
                  />
                </label>
                {panel === "Личные данные" && <p>{mail}</p>}
                <button className="buyer-cta" disabled={busy}>
                  {busy ? "Сохранение…" : "Готово"}
                </button>
                {error && <p role="alert">{error}</p>}
              </form>
            )}
          </div>
        </Sheet>
      )}
    </div>
  );
}
