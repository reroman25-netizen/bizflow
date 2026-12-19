import { useEffect, useState } from "react";
import { GripVertical, Upload, ArrowUp, ArrowDown, Trash2 } from "lucide-react";
import { getSupabaseClient } from "@/lib/supabaseClient";
import { uploadSlideMedia } from "@/lib/uploadSlideMedia";
import type { AppDesign, Block } from "@/lib/appDesign.server";
import { PrimaryButton } from "@/components/business-ui";
type Asset = {
  archived: boolean;
  id: string;
  url: string;
  kind: "image" | "video";
  folder: string;
};
type Scope = { business: string; id: string };
async function read(
  scope: Scope,
  action: string,
  signal: AbortSignal,
  revision?: number,
) {
  const {
    data: { session },
  } = await getSupabaseClient().auth.getSession();
  if (!session) throw Error();
  const res = await fetch(
    "/api/dashboard/apps?" +
      new URLSearchParams({
        action,
        id: scope.id,
        ...(revision ? { revision: String(revision) } : {}),
      }),
    {
      signal,
      cache: "no-store",
      headers: {
        Authorization: "Bearer " + session.access_token,
        "X-Tiyin-Business": scope.business,
      },
    },
  );
  const data = await res.json();
  if (!res.ok || data.business !== scope.business || data.id !== scope.id)
    throw Error();
  return data;
}
export function useMedia(
  { business, id }: Scope,
  enabled: boolean,
  withProfile = false,
) {
  const [profile, setProfile] = useState<
    import("@/components/pwa/Renderer").Profile
  >({});
  const [assets, set] = useState<Asset[]>([]),
    [tick, reload] = useState(0),
    [error, warn] = useState("");
  useEffect(() => {
    if (!enabled || !id) return;
    const controller = new AbortController();
    warn("");
    if (withProfile)
      read({ business, id }, "management", controller.signal)
        .then((r) => {
          if (!controller.signal.aborted) setProfile(r.profile ?? {});
        })
        .catch(() => {
          if (!controller.signal.aborted) {
            setProfile({});
            warn("Не удалось загрузить данные приложения");
          }
        });
    read({ business, id }, "media", controller.signal)
      .then((r) => {
        if (!controller.signal.aborted) set(r.assets);
      })
      .catch(() => {
        if (!controller.signal.aborted) warn("Не удалось открыть медиатеку");
      });
    return () => controller.abort();
  }, [enabled, id, business, tick, withProfile]);
  async function archive(asset: Asset) {
    const {
      data: { session },
    } = await getSupabaseClient().auth.getSession();
    if (!session) throw Error();
    const r = await fetch("/api/dashboard/apps", {
      method: "POST",
      headers: {
        Authorization: "Bearer " + session.access_token,
        "X-Tiyin-Business": business,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        action: "archive",
        id,
        asset: asset.id,
        archived: !asset.archived,
      }),
    });
    if (!r.ok) throw Error();
    reload((n) => n + 1);
  }
  return {
    profile,
    assets,
    archive,
    error,
    refresh: () => reload((n) => n + 1),
    business,
  };
}
export function Visual({
  asset,
  thumb = false,
}: {
  asset?: Asset;
  thumb?: boolean;
}) {
  if (!asset) return <p>Файл недоступен</p>;
  return asset.kind === "video" ? (
    <video
      className="ta-asset"
      src={asset.url}
      controls={!thumb}
      playsInline
      preload="metadata"
      muted={thumb}
    />
  ) : (
    <img className="ta-asset" src={asset.url} loading="lazy" alt="" />
  );
}
export function Library({
  model,
  add,
  initial,
}: {
  initial: "cover" | "image" | "slide";
  model: ReturnType<typeof useMedia>;
  add: (block: Block) => void;
}) {
  const [busy, set] = useState(false),
    [error, warn] = useState(""),
    [mode, choose] = useState<"cover" | "slide" | "image">(initial),
    [filter, show] = useState("");
  return (
    <>
      <div className="ta-strip">
        {(["cover", "image", "slide"] as const).map((k, i) => (
          <button key={k} aria-pressed={mode === k} onClick={() => choose(k)}>
            {["Обложка", "Медиа", "Слайд"][i]}
          </button>
        ))}
      </div>
      <label className="ta-upload">
        <Upload size={18} />
        {busy ? "Загрузка…" : "Загрузить фото или видео"}
        <input
          type="file"
          disabled={busy}
          accept="image/jpeg,image/png,image/webp,image/gif,image/avif,image/heic,video/mp4,video/quicktime,video/webm,video/3gpp"
          onChange={async (e) => {
            const file = e.currentTarget.files?.[0];
            e.currentTarget.value = "";
            if (!file) return;
            set(true);
            warn("");
            const result = await uploadSlideMedia({
              businessId: model.business,
              file,
            });
            set(false);
            if (result.error) warn(result.error);
            else {
              show("");
              if (result.mediaType === "video") choose("slide");
              model.refresh();
            }
          }}
        />
      </label>
      <p className="tb-muted">
        Фото до 15 МиБ · MP4, MOV, WebM, 3GP до 50 МиБ. Файлы общие для бизнеса
        и доступны по публичной ссылке.
      </p>
      {(error || model.error) && <p role="alert">{error || model.error}</p>}
      <div className="ta-strip">
        {["", "products", "covers", "slides", "video", "archive"].map(
          (k, i) => (
            <button
              key={k}
              aria-pressed={filter === k}
              onClick={() => {
                show(k);
                if (k === "video") choose("slide");
              }}
            >
              {["Все", "Товары", "Обложки", "Слайды", "Видео", "Архив"][i]}
            </button>
          ),
        )}
      </div>
      <div className="ta-gallery">
        {model.assets
          .filter((a) =>
            filter === "archive"
              ? a.archived
              : !a.archived &&
                (!filter || a.folder === filter || a.kind === filter),
          )
          .map((a) => (
            <div key={a.id}>
              <button
                disabled={
                  a.archived || (mode === "cover" && a.kind === "video")
                }
                onClick={() =>
                  add({
                    kind: mode,
                    media: a.id,
                    text:
                      mode === "slide"
                        ? "Акция"
                        : a.kind === "video"
                          ? "Видео"
                          : "Фото",
                  })
                }
              >
                <Visual asset={a} thumb />
                {a.kind === "video"
                  ? "Видео"
                  : a.folder === "products"
                    ? "Фото товара"
                    : "Фото"}
              </button>
              <button
                className="ta-archive"
                disabled={busy}
                onClick={async () => {
                  set(true);
                  warn("");
                  try {
                    await model.archive(a);
                    show(a.archived ? "" : "archive");
                  } catch {
                    warn("Не удалось изменить архив");
                  } finally {
                    set(false);
                  }
                }}
              >
                {a.archived ? "Вернуть" : "В архив"}
              </button>
            </div>
          ))}
      </div>
      <p className="tb-muted">Архив общий. Файлы в оформлении сохранятся.</p>
    </>
  );
}
export function History({
  scope,
  head,
  restore,
  busy,
}: {
  scope: Scope;
  head: number;
  restore: (d: AppDesign) => void;
  busy: boolean;
}) {
  const [number, pick] = useState(head - 1),
    [item, set] = useState<{
      document: AppDesign;
      state: string;
      created: string;
      revision: number;
    }>(),
    [failed, warn] = useState(false);
  const { business, id } = scope;
  useEffect(() => {
    const c = new AbortController();
    warn(false);
    set(undefined);
    read({ business, id }, "history", c.signal, number)
      .then((r) => {
        if (!c.signal.aborted) set(r);
      })
      .catch(() => {
        if (!c.signal.aborted) warn(true);
      });
    return () => c.abort();
  }, [number, business, id]);
  return (
    <>
      <div className="ta-strip">
        <button disabled={number <= 1 || busy} onClick={() => pick(number - 1)}>
          ← Раньше
        </button>
        <strong>Версия {number}</strong>
        <button
          disabled={number >= head - 1 || busy}
          onClick={() => pick(number + 1)}
        >
          Позже →
        </button>
      </div>
      {failed ? (
        <p role="alert">Версия недоступна</p>
      ) : item?.revision === number ? (
        <>
          <p>
            {item.state === "draft" ? "Черновик" : "Публикация"} ·{" "}
            {new Date(item.created).toLocaleString("ru-RU")}
          </p>
          {item.document.pages.map((p, i) => (
            <div key={i}>
              <strong>{p.title}</strong>
              <p className="tb-muted">
                {p.blocks.map((b) => b.text).join(" · ")}
              </p>
            </div>
          ))}
          <p>
            Появится новый черновик. Опубликованная версия останется прежней.
          </p>
          <PrimaryButton disabled={busy} onClick={() => restore(item.document)}>
            Восстановить в черновик
          </PrimaryButton>
        </>
      ) : (
        <p>Загрузка…</p>
      )}
    </>
  );
}
export function PageEditor({
  pages,
  at,
  menu,
  save,
}: {
  pages: AppDesign["pages"];
  at: number;
  menu: boolean;
  save: (pages: AppDesign["pages"], at: number) => void;
}) {
  return (
    <>
      {pages.map((p, i) => {
        const patch = (value: Partial<typeof p>) =>
          save(
            pages.map((q, j) => (i === j ? { ...q, ...value } : q)),
            at,
          );
        return (
          <div className="ta-page" key={i}>
            <div className="tb-row">
              <input
                aria-label={menu ? "Подпись меню" : "Название страницы"}
                className="ta-input tb-grow"
                maxLength={menu ? 20 : 40}
                value={menu ? (p.label ?? p.title) : p.title}
                onChange={(e) =>
                  patch(
                    menu
                      ? { label: e.target.value || undefined }
                      : { title: e.target.value },
                  )
                }
              />
              <button
                aria-label="Поднять страницу"
                disabled={!i}
                onClick={() => {
                  const next = [...pages];
                  next.splice(i - 1, 0, ...next.splice(i, 1));
                  save(next, next.indexOf(pages[at]));
                }}
              >
                <ArrowUp size={18} />
              </button>
              {menu ? (
                <button onClick={() => patch({ hidden: !p.hidden })}>
                  {p.hidden ? "Показать" : "Скрыть"}
                </button>
              ) : (
                <button
                  aria-label="Удалить страницу"
                  disabled={pages.length === 1}
                  onClick={() => {
                    if (confirm("Удалить страницу вместе с блоками?"))
                      save(
                        pages.filter((q) => q !== p),
                        0,
                      );
                  }}
                >
                  <Trash2 size={18} />
                </button>
              )}
            </div>
          </div>
        );
      })}
    </>
  );
}
export function BlockList({
  blocks,
  save,
  edit,
}: {
  blocks: Block[];
  save: (blocks: Block[]) => void;
  edit: (i: number) => void;
}) {
  const [target, mark] = useState(-1);
  function move(i: number, j: number) {
    if (j < 0 || j >= blocks.length || j === i) return;
    const next = [...blocks];
    next.splice(j, 0, ...next.splice(i, 1));
    save(next);
  }
  return (
    <div>
      {blocks.map((b, i) => (
        <div
          className={"tb-row ta-block" + (target === i ? " over" : "")}
          key={i}
          data-index={i}
        >
          <button
            className="ta-grip"
            aria-label="Перетащить блок"
            onPointerDown={(e) =>
              e.currentTarget.setPointerCapture(e.pointerId)
            }
            onPointerMove={(e) => {
              if (e.currentTarget.hasPointerCapture(e.pointerId)) {
                const to = document
                  .elementFromPoint(e.clientX, e.clientY)
                  ?.closest<HTMLElement>(".ta-block");
                mark(to ? Number(to.dataset.index) : -1);
              }
            }}
            onPointerCancel={() => mark(-1)}
            onPointerUp={() => {
              move(i, target);
              mark(-1);
            }}
          >
            <GripVertical size={17} />
          </button>
          <button className="tb-grow" onClick={() => edit(i)}>
            <small>
              {
                {
                  image: "Медиа",
                  slide: "Слайд",
                  text: "Текст",
                  cover: "Обложка",
                  section: "Раздел",
                  product: "Товар",
                }[b.kind]
              }
            </small>
            {b.text} ✎
          </button>
          <button
            aria-label="Поднять"
            disabled={!i}
            onClick={() => move(i, i - 1)}
          >
            <ArrowUp size={17} />
          </button>
          <button
            aria-label="Опустить"
            disabled={i === blocks.length - 1}
            onClick={() => move(i, i + 1)}
          >
            <ArrowDown size={17} />
          </button>
          <button
            aria-label="Удалить"
            onClick={() => save(blocks.filter((_, j) => i !== j))}
          >
            <Trash2 size={17} />
          </button>
        </div>
      ))}
    </div>
  );
}
