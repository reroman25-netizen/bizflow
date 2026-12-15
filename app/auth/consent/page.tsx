"use client";
import { useEffect, useRef, useState } from "react";
import { authorization, consent } from "@/lib/identityOAuth";
import { getSupabaseClient } from "@/lib/supabaseClient";
export default function Consent() {
  const once = useRef(false);
  const [error, fail] = useState(false),
    [busy, wait] = useState(false);
  const [grant, set] = useState<{
    id: string;
    origin: string;
    actor: string;
    email: string;
  }>();
  useEffect(() => {
    if (once.current) return;
    once.current = true;
    (async () => {
      const id = authorization();
      const auth = getSupabaseClient().auth;
      const {
        data: { session },
      } = await auth.getSession();
      if (!session) {
        location.replace("/auth?returnTo=/auth/consent");
        return;
      }
      const {
        data: { user },
      } = await auth.getUser(session.access_token);
      if (!user || user.is_anonymous) throw Error();
      const origin = await consent(id, session.access_token, user.id);
      if (origin)
        set({
          origin,
          id,
          actor: user.id,
          email: user.email?.endsWith("@telegram.tiyin.kz")
            ? "Telegram"
            : user.email || "TIYIN ID",
        });
    })().catch(() => fail(true));
  }, []);
  async function decide(action: "approve" | "deny") {
    if (!grant || busy) return;
    wait(true);
    try {
      const {
        data: { session },
      } = await getSupabaseClient().auth.getSession();
      if (session?.user.id !== grant.actor) throw Error();
      await consent(
        grant.id,
        session.access_token,
        grant.actor,
        action,
        grant.origin,
      );
    } catch {
      fail(true);
    }
  }
  return (
    <main className="ui-auth ui-screen p-5">
      <section className="ui-panel max-w-sm mx-auto p-6 space-y-4">
        <h1 className="text-xl font-semibold">Вход в TIYIN ID</h1>
        {error ? (
          <p role="alert">
            Не удалось подтвердить вход. Вернитесь в исходный сервис и начните
            заново.
          </p>
        ) : grant ? (
          <>
            <p>{grant.email}</p>
            <p>
              Разрешить сервису {new URL(grant.origin).hostname} войти от вашего
              имени и получить доступ к вашей почте и данным аккаунта в пределах
              ваших прав?
            </p>
            <button
              disabled={busy}
              className="ui-primary w-full"
              onClick={() => decide("approve")}
            >
              Продолжить
            </button>
            <button
              disabled={busy}
              className="w-full py-3"
              onClick={() => decide("deny")}
            >
              Отмена
            </button>
          </>
        ) : (
          <p>Проверяем запрос…</p>
        )}
      </section>
    </main>
  );
}
