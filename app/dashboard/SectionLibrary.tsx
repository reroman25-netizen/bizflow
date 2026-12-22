import { useState, useEffect } from "react";
import { getSupabaseClient } from "@/lib/supabaseClient";
import type { Section } from "@/lib/catalogSections";
import type { Asset } from "@/components/pwa/Renderer";

export function useSections(business: string, enabled: boolean) {
  const [data, set] = useState<{
    revision: number;
    sections: Section[];
    assets: Asset[];
  }>({ revision: 0, sections: [], assets: [] });
  const [busy, lock] = useState(false),
    [error, warn] = useState("");
  async function load(sections?: Section[], signal?: AbortSignal) {
    lock(true);
    warn("");
    try {
      const {
        data: { session },
      } = await getSupabaseClient().auth.getSession();
      if (!session) throw Error();
      const res = await fetch(
        "/api/dashboard/apps" + (sections ? "" : "?action=sections"),
        {
          signal,
          method: sections ? "POST" : "GET",
          headers: {
            Authorization: "Bearer " + session.access_token,
            "X-Tiyin-Business": business,
            "Content-Type": "application/json",
          },
          body: sections
            ? JSON.stringify({
                action: "sections",
                expected: data.revision,
                sections,
              })
            : undefined,
        },
      );
      if (!res.ok) throw Error(res.status + "");
      const next = await res.json();
      if (!Array.isArray(next.sections)) throw Error();
      if (!signal?.aborted) set(next);
      return true;
    } catch (e) {
      if (!signal?.aborted)
        warn(
          String(e).includes("409")
            ? "Каталог изменён на другом устройстве. Обновите разделы."
            : sections
              ? "Не удалось сохранить раздел. Проверьте данные и обновите каталог."
              : "Разделы недоступны. Обновите каталог.",
        );
      return false;
    } finally {
      if (!signal?.aborted) lock(false);
    }
  }
  useEffect(() => {
    if (!enabled) return;
    const c = new AbortController();
    void load(undefined, c.signal);
    return () => c.abort();
  }, [business, enabled]);
  return { ...data, busy, error, load, warn };
}
export function SectionTabs({
  sections,
  index,
  choose,
}: {
  sections: Section[];
  index: number;
  choose: (i: number) => void;
}) {
  return (
    <div className="ta-strip">
      <button aria-pressed={index === -1} onClick={() => choose(-1)}>
        Все
      </button>
      {sections.map((s, i) => (
        <button
          key={s.name}
          aria-pressed={i === index}
          onClick={() => choose(i)}
        >
          {s.name}
        </button>
      ))}
    </div>
  );
}
