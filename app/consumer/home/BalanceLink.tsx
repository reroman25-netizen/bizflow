"use client";
import { useState, useEffect } from "react";
import { consumerAction } from "@/lib/consumerAction";
export function BalanceLink({
  token,
  shop,
  linked,
  reload,
}: {
  token: string;
  shop: string;
  linked: boolean;
  reload: () => void;
}) {
  const [code, set] = useState("");
  const [busy, lock] = useState(false);
  const [message, notify] = useState("");
  useEffect(() => {
    if (!code) return;
    const timer = setTimeout(() => {
      set("");
      notify("Срок действия кода истёк");
    }, 300000);
    return () => clearTimeout(timer);
  }, [code]);
  async function run(op: string) {
    lock(true);
    notify("");
    try {
      const result = await consumerAction(token, { shop, op });
      if (result.code) set(result.code);
      else reload();
    } catch {
      notify(
        "Не удалось обновить привязку. Проверьте подключение и повторите.",
      );
    } finally {
      lock(false);
    }
  }
  return (
    <>
      {code && !linked ? (
        <>
          <p>
            Покажите код только владельцу этой компании. Он действует 5 минут и
            откроет вам просмотр бонусов после проверки личности.
          </p>
          <button
            className="ca-link"
            style={{
              overflowWrap: "anywhere",
              userSelect: "text",
              display: "block",
            }}
            onClick={() =>
              navigator.clipboard
                ?.writeText(code)
                .then(() => notify("Код скопирован"))
                .catch(() => notify("Выделите код вручную"))
            }
          >
            {code}
          </button>
          <button
            className="ca-link"
            disabled={busy}
            onClick={() => {
              set("");
              void run("unlink");
            }}
          >
            Отменить привязку
          </button>
        </>
      ) : (
        <button
          className="ca-link"
          disabled={busy}
          onClick={() => void run(linked ? "unlink" : "issue")}
        >
          {busy
            ? "Обновляем…"
            : linked
              ? "Отвязать бонусный профиль"
              : "Привязать бонусный профиль"}
        </button>
      )}
      {message && <p role="status">{message}</p>}
    </>
  );
}
