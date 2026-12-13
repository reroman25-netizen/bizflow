"use client";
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
        const roleMode = searchParams.get("role") === "client" ? "client" : "business";
        const code = searchParams.get("code");

        if (code) {
          await supabase.auth.exchangeCodeForSession(code);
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

        if (!session || !user) {
          setErrorMsg("Не удалось завершить вход через Google. Попробуйте ещё раз.");
          return;
        }

        // Проверяем/создаём профиль
        const { data: existingProf, error: readError } = await supabase
          .from("profiles")
          .select("id, role, full_name")
          .eq("id", user.id)
          .maybeSingle();

        if (readError) throw readError;
        const metaName =
          (user.user_metadata?.full_name as string | undefined) ||
          (user.user_metadata?.name as string | undefined) ||
          "";

        let finalRole = existingProf?.role || roleMode;

        if (!existingProf) {
          const { error: createError } = await supabase.from("profiles").insert({
            id: user.id,
            email: user.email || "",
            full_name: metaName,
            role: roleMode,
          });
          if (createError) throw createError;
          finalRole = roleMode;
        } else if (!existingProf.full_name && metaName) {
          await supabase
            .from("profiles")
            .update({ full_name: metaName })
            .eq("id", user.id);
        }

        if (roleMode === "client" && searchParams.get("from") === "consumer") { router.replace("/consumer/home"); return; }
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

        if (finalRole === "client") {
          router.replace("/");
        } else {
          router.replace("/dashboard");
        }
      } catch {
        setErrorMsg("Ошибка соединения при завершении входа через Google.");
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
            onClick={() => router.replace("/auth?mode=business&tab=login")}
            className="w-full py-3 ui-primary text-sm font-semibold"
          >
            Вернуться ко входу
          </button>
        </div>
      </div>
    );
  }

  return (
    <Loading label="Выполняем вход через Google..." />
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
