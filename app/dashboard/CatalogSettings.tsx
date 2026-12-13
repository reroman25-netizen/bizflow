"use client";
import { useState, useEffect } from "react";
import { consumerAction } from "@/lib/consumerAction";

export function CatalogSettings({
  token,
  shop,
  client,
}: {
  token: string;
  shop: string;
  client?: string;
}) {
  const [state, set] = useState<{ published: boolean; linked: boolean }>();
  const [busy, lock] = useState(false);
  const [code, enter] = useState("");
  const [error, warn] = useState("");
  useEffect(() => {
    let live = true;
    consumerAction(token, { op: "status", shop, client })
      .then((s) => {
        if (live) set(s);
      })
      .catch(() => {
        if (live) set(undefined);
      });
    return () => {
      live = false;
    };
  }, [shop, client, token]);
  if (!state) return null;
  async function run(op: string) {
    lock(true);
    warn("");
    try {
      set(
        await consumerAction(token, {
          op,
          shop,
          client,
          published: !state?.published,
          code: code.trim(),
        }),
      );
      enter("");
    } catch {
      warn("Изменение не подтверждено. Проверьте права и срок действия кода.");
    } finally {
      lock(false);
    }
  }
  return (
    <div className="tb-card p-4 space-y-3">
      <strong>{client ? "Бонусы в TIYIN ID" : "Каталог TIYIN App"}</strong>
      {client && !state.linked && (
        <>
          <p className="tb-muted">
            Проверьте личность клиента лично. Код из карточки компании откроет
            доступ к балансу выбранного профиля.
          </p>
          <input
            className="w-full p-2"
            aria-label="Код TIYIN ID"
            autoComplete="off"
            placeholder="Одноразовый код"
            value={code}
            onChange={(e) => enter(e.target.value)}
          />
        </>
      )}
      {!client && (
        <p className="tb-muted">
          Публикация открывает компанию и доступные предложения в поиске TIYIN.
        </p>
      )}
      <button
        type="button"
        className="ui-primary"
        disabled={
          busy ||
          (!!client && !state.linked && !/^[a-f0-9]{32}$/.test(code.trim()))
        }
        onClick={() =>
          run(client ? (state.linked ? "remove" : "confirm") : "publish")
        }
      >
        {busy
          ? "Сохраняем…"
          : client
            ? state.linked
              ? "Отвязать профиль"
              : "Подтвердить привязку"
            : state.published
              ? "Снять с публикации"
              : "Опубликовать компанию"}
      </button>
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
