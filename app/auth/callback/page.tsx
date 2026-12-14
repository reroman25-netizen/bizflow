"use client";
import { identityDestination, isConsumerLogin } from "@/lib/identityDestination";
import { Loading } from "@/components/ui/Loading";

import { useEffect, useState, Suspense } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { getSupabaseClient } from "@/lib/supabaseClient";

function AuthCallbackHandler() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [errorMsg, setErrorMsg] = useState("");

  useEffect(() => {
    const finishOAuth = async () => {
      try {
        const supabase = getSupabaseClient();
        const consumer = isConsumerLogin(window.location.hostname, searchParams.get("from"));
        if (searchParams.has("error") || new URLSearchParams(location.hash.slice(1)).has("error")) throw new Error();
        const roleMode = consumer || searchParams.get("role") === "client" ? "client" : "business";
        const code = searchParams.get("code");

        if (code) {
          const { error } = await supabase.auth.exchangeCodeForSession(code);
          if (error) throw error;
        }

        // Ждём немного, если Supabase разбирает hash-токен
        let { data } = await supabase.auth.getSession();
        if (!data.session) {
          await new Promise((r) => setTimeout(r, 400));
          const retry = await supabase.auth.getSession();
          data = retry.data;
        }

        const session = data.session;
        const user = session?.user;

        if (!session || !user || user.is_anonymous) {
          setErrorMsg("Не удалось завершить вход в TIYIN ID. Попробуйте ещё раз.");
          return;
        }

        // Проверяем/создаём профиль
        const { data: existingProf, error: readError } = await supabase
          .from("profiles")
          .select("id, full_name")
          .eq("id", user.id)
          .maybeSingle();

        if (readError) throw readError;
        const metaName =
          (user.user_metadata?.full_name as string | undefined) ||
          (user.user_metadata?.name as string | undefined) ||
          "";


        if (!existingProf) {
          const { error: createError } = await supabase.from("profiles").insert({
            id: user.id,
            email: user.email || "",
            full_name: metaName,
            role: roleMode,
          });
          if (createError && createError.code !== "23505") throw createError;
        } else if (!existingProf.full_name && metaName) {
          await supabase
            .from("profiles")
            .update({ full_name: metaName })
            .eq("id", user.id);
        }

        if (consumer) { router.replace("/consumer/home"); return; }
        const checkRes = await fetch("/api/admin/check", {
          headers: { Authorization: `Bearer ${session.access_token}` },
        });
        if (checkRes.ok) {
          const checkJson = await checkRes.json();
          if (checkJson.isAdmin) {
            router.replace("/admin");
            return;
          }
        }

        router.replace(identityDestination(consumer, roleMode));
      } catch {
        setErrorMsg("Не удалось завершить вход в TIYIN ID. Повторите попытку.");
      }
    };

    finishOAuth();
  }, [router, searchParams]);

  if (errorMsg) {
    return (
      <div className="min-h-dvh bg-tiyin-bg flex items-center justify-center px-4">
        <div className="max-w-sm w-full ui-panel p-6 text-center space-y-4 shadow-sm">
          <div role="alert" className="text-sm font-semibold text-red-700">{errorMsg}</div>
          <button
            type="button"
            onClick={() => router.replace(isConsumerLogin(location.hostname, searchParams.get("from")) ? "/auth?mode=client&from=consumer&tab=login" : "/auth?mode=business&tab=login")}
            className="w-full py-3 ui-primary text-sm font-semibold"
          >
            Вернуться ко входу
          </button>
        </div>
      </div>
    );
  }

  return (
    <Loading label="Выполняем вход в TIYIN ID..." />
  );
}

export default function AuthCallbackPage() {
  return (
    <Suspense
      fallback={
        <Loading label="Выполняем вход..." />
      }
    >
      <AuthCallbackHandler />
    </Suspense>
  );
}
