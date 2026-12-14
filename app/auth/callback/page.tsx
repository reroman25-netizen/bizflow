"use client";
import { useEffect, useRef, useState } from "react";
import { getSupabaseClient } from "@/lib/supabaseClient";
import { takeFlow, personal } from "@/lib/identityFlow";
import { Loading } from "@/components/ui/Loading";

export default function Callback() {
  const running = useRef(false);
  const [error, setError] = useState(false);
  const [reset, setReset] = useState<{ uid: string; target: string } | null>(
    null,
  );
  const [busy, setBusy] = useState(false);
  const [retry, setRetry] = useState("/auth");
  useEffect(() => {
    if (running.current) return;
    running.current = true;
    (async () => {
      const q = new URLSearchParams(location.search);
      const code = q.get("code");
      const fragment = location.hash;
      history.replaceState(null, "", "/auth/callback");
      if (!code || q.has("error") || fragment) throw Error();
      const f = takeFlow();
      setRetry("/auth?returnTo=" + encodeURIComponent(f.target));
      const db = getSupabaseClient();
      const { data, error } = await db.auth.exchangeCodeForSession(code);
      if (error || !data.session) throw Error();
      const {
        data: { user },
      } = await db.auth.getUser();
      const recovery =
        "redirectType" in data && data.redirectType === "recovery";
      const linked = f.kind === "google-link" || f.kind === "mail";
      if (
        !user ||
        user.is_anonymous ||
        user.id !== data.session.user.id ||
        (linked && user.id !== f.actor) ||
        (f.kind === "recovery") !== recovery ||
        (["google-link", "google"].includes(f.kind) &&
          (!user.email_confirmed_at ||
            !user.identities?.some(
              (i) =>
                i.provider === "google" &&
                i.identity_data?.email_verified === true,
            ))) ||
        (["signup", "mail", "recovery"].includes(f.kind) &&
          (!user.email_confirmed_at ||
            !personal(user.email) ||
            user.email?.toLowerCase() !== f.email))
      ) {
        await db.auth.signOut({ scope: "local" });
        throw Error();
      }
      if (recovery) {
        setReset({ uid: user.id, target: f.target });
        return;
      }
      const { data: profile, error: read } = await db
        .from("profiles")
        .select("id")
        .eq("id", user.id)
        .maybeSingle();
      if (read) throw read;
      if (!profile) {
        const { error } = await db.from("profiles").insert({
          id: user.id,
          email: user.email,
          full_name: String(user.user_metadata?.full_name || "").slice(0, 120),
          role: "client",
        });
        if (error && error.code !== "23505") throw error;
      }
      location.replace(f.target);
    })().catch(() => setError(true));
  }, []);
  if (error)
    return (
      <main className="ui-auth ui-screen p-5">
        <div className="ui-panel max-w-sm mx-auto p-6">
          <p role="alert">
            Не удалось подтвердить операцию. Откройте последнюю ссылку в
            браузере, где начали вход, или повторите запрос.
          </p>
          <a className="ui-primary mt-4" href={retry}>
            Ко входу
          </a>
        </div>
      </main>
    );
  if (!reset) return <Loading label="Подтверждаем TIYIN ID…" />;
  return (
    <main className="ui-auth ui-screen p-5">
      <form
        className="ui-panel max-w-sm mx-auto p-6 space-y-4"
        onSubmit={async (e) => {
          e.preventDefault();
          const password = String(
            new FormData(e.currentTarget).get("password"),
          );
          setBusy(true);
          try {
            const { auth } = getSupabaseClient();
            if ((await auth.getUser()).data.user?.id !== reset.uid)
              throw Error();
            const { error } = await auth.updateUser({ password });
            if (error) throw error;
            const logout = await auth.signOut({ scope: "global" });
            if (logout.error) throw logout.error;
            location.replace(retry);
          } catch {
            setError(true);
          } finally {
            setBusy(false);
          }
        }}
      >
        <h1 className="ui-title">Новый пароль</h1>
        <input
          type="password"
          name="password"
          required
          minLength={10}
          placeholder="Не менее 10 символов"
          autoComplete="new-password"
          className="ui-field w-full p-3"
        />
        <button disabled={busy} className="ui-primary w-full">
          Сохранить и войти заново
        </button>
      </form>
    </main>
  );
}
