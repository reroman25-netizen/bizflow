"use client";
import { useEffect, useRef, useState } from "react";
import { finishOAuth } from "@/lib/identityOAuth";
import { getSupabaseClient } from "@/lib/supabaseClient";
export default function SSO() {
  const once = useRef(false);
  const [error, fail] = useState(false);
  useEffect(() => {
    if (once.current) return;
    once.current = true;
    (async () => {
      const auth = getSupabaseClient().auth;
      const current = await auth.getSession();
      if (current.error) throw Error();
      const { user, tokens, target } = await finishOAuth(
        current.data.session?.user.id,
      );
      const latest = await auth.getSession();
      if (
        latest.error ||
        (latest.data.session && latest.data.session.user.id !== user.id)
      )
        throw Error();
      const result = await auth.setSession(tokens);
      if (result.error || result.data.user?.id !== user.id) throw Error();
      location.replace(target);
    })().catch(() => fail(true));
  }, []);
  return (
    <main className="ui-auth ui-screen p-5">
      <section className="ui-panel max-w-sm mx-auto p-6">
        {error ? (
          <>
            <p role="alert">
              Сеанс не подтверждён. Проверьте выбранный аккаунт и повторите вход
              в исходном браузере.
            </p>
            <a className="ui-primary mt-4" href="/auth">
              Ко входу
            </a>
          </>
        ) : (
          <p>Завершаем вход…</p>
        )}
      </section>
    </main>
  );
}
