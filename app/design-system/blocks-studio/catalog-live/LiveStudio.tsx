"use client";

import { useEffect, useState } from "react";
import { Workspace, RequestError, endpoint, accessToken } from "../Workspace";

type Scope = { app: string; name: string };
const login = "/auth?returnTo=" + encodeURIComponent("/design-system/blocks-studio/catalog-live");

export default function LiveStudio({ app, guest }: { app?: string; guest: boolean }) {
  const [scopes, setScopes] = useState<Scope[]>();
  const [selected, select] = useState<string>();
  const [error, setError] = useState<number>();
  useEffect(() => {
    if (guest) return;
    let live = true;
    async function list() {
      const access = await accessToken();
      const response = await fetch(endpoint + "?scopes", {
        cache: "no-store", headers: { Authorization: "Bearer " + access },
      });
      if (!response.ok) throw new RequestError(response.status);
      const values: Scope[] = await response.json();
      if (live) {
        setScopes(values);
        select(values.some((item) => item.app === app) ? app : values[0]?.app);
      }
    }
    list().catch((error) => {
      if (live) setError(error instanceof RequestError ? error.status : 503);
    });
    return () => { live = false; };
  }, [app, guest]);

  const target = guest ? app : selected;
  if (error === 401) return <p>Для редактирования войдите в TIYIN. <a href={login}>Войти</a></p>;
  if (error) return <p role="alert">Не удалось открыть витрины. Обновите страницу.</p>;
  if (!target && (guest || scopes)) return <p>Нет доступных витрин.</p>;
  if (!target) return <p role="status">Загрузка витрин…</p>;
  return <Workspace key={target} app={target} scopes={scopes ?? []} select={select} guest={guest} />;
}
