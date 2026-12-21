import { useState, useEffect } from "react";
import { Plus, Folder, ChevronLeft, Store } from "lucide-react";
import { Sheet } from "@/components/ui/Sheet";
import { VisualStorefrontEditor } from "@/components/VisualStorefrontEditor";
import { getSupabaseClient } from "@/lib/supabaseClient";
import { getProductPhotos } from "@/lib/storeProduct";
import { uploadSlideMedia } from "@/lib/uploadSlideMedia";
import { formatKZT } from "@/lib/format";
import type { Section, Slide } from "@/lib/catalogSections";
import type { LibraryContext } from "./AppCatalog";
import type { Asset } from "@/components/pwa/Renderer";
import type { Product } from "@/lib/types";
import "./sectionLibrary.css";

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
export function SectionLibrary({
  library,
  apps,
  preview,
}: {
  library: LibraryContext;
  apps: () => void;
  preview: boolean;
}) {
  const { business, products, onProductsChange } = library;
  const { sections, assets, load, busy, error, warn } = useSections(
    business.id,
    !preview,
  );
  const [at, set] = useState(-1),
    [panel, open] = useState(""),
    [text, input] = useState(""),
    [price, cost] = useState(""),
    [ratio, size] = useState(1),
    [file, upload] = useState<File>(),
    [category, pick] = useState(""),
    [saving, lock] = useState(false),
    [id, edit] = useState(""),
    [pending, start] = useState(false),
    [slide, slot] = useState(-1);
  const other = products.filter(
    (p) => !sections.some((s) => s.products.includes(p.id)),
  );
  const all: Section[] = other.length
    ? [
        ...sections,
        {
          name: "Без раздела",
          products: other.map((p) => p.id),
          categories: [],
          slides: [],
        },
      ]
    : sections;
  const s = all[at],
    rows = products.filter((p) => s?.products.includes(p.id)),
    categories = Array.from(
      new Set([
        ...(s?.categories || []),
        ...rows.map((p) => p.category || "").filter(Boolean),
      ]),
    );
  const close = () => {
    open("");
    warn("");
  };
  function form(t: string, v = "", i = -1) {
    input(v);
    open(t);
    warn("");
    slot(i);
    size(s?.slides[i]?.ratio ?? 1);
    cost(s?.slides[i]?.price ?? "");
    upload(undefined);
  }
  function product(service: boolean, key = "") {
    edit(key);
    start(true);
    open(service ? "Услуга" : "Товар");
  }
  async function persist(next: Section[], added?: string) {
    const ids = new Set(products.map((p) => p.id));
    if (added) ids.add(added);
    const ok = await load(
      next.map((r) => ({
        ...r,
        products: r.products.filter((p) => ids.has(p)),
      })),
    );
    if (ok) close();
    return ok;
  }
  function patch(fields: Partial<Section>, added?: string) {
    return persist(
      sections.map((v, i) => (i === at ? { ...v, ...fields } : v)),
      added,
    );
  }
  async function submit() {
    const v = text.trim();
    if (panel === "Раздел") {
      if (!v || sections.some((z) => z.name.toLowerCase() === v.toLowerCase()))
        return warn("Введите уникальное название");
      if (
        await persist([
          ...sections,
          { name: v, products: [], categories: [], slides: [] },
        ])
      ) {
        set(sections.length);
        pick("");
      }
    } else if (panel === "Категория") {
      if (!v || categories.includes(v))
        return warn("Введите уникальное название");
      let icons = s.icons;
      if (file) {
        if (!file.type.startsWith("image/"))
          return warn("Выберите изображение");
        const result = await uploadSlideMedia({
          businessId: business.id,
          file,
        });
        if (!result.url || result.mediaType !== "image")
          return warn(result.error || "Ошибка загрузки");
        icons = {
          ...icons,
          [v]:
            "s_" + result.url.split("/").pop()!.split("?")[0].replace(".", "_"),
        };
      }
      if (await patch({ categories: [...s.categories, v], icons })) pick(v);
    } else {
      let key = s.slides[slide]?.id;
      if (file) {
        const result = await uploadSlideMedia({
          businessId: business.id,
          file,
        });
        if (!result.url || result.error)
          return warn(result.error || "Ошибка загрузки");
        const name = result.url
          .split("/")
          .pop()!
          .split("?")[0]
          .replace(".", "_");
        key = (result.mediaType === "video" ? "v_" : "s_") + name;
      }
      if (!key) return warn("Выберите фото или видео");
      const slides = s.slides.slice();
      slides[slide < 0 ? slides.length : slide] = {
        id: key,
        title: v,
        price,
        ratio,
      };
      await patch({ slides });
    }
  }
  const add = (label: string, click: () => void, kind = "") => (
    <button type="button" className={"sc-slot " + kind} onClick={click}>
      <Plus />
      {label}
    </button>
  );
  const status = error && (
    <div role="alert">
      {error}
      <button
        onClick={() => {
          close();
          void load();
        }}
      >
        Обновить
      </button>
    </div>
  );
  const canEdit = s && at < sections.length;
  return (
    <div className="sc tb-stack">
      {!panel && status}
      {!s ? (
        <>
          <h1>Каталог</h1>
          <div className="sc-grid">
            {!preview && add("Добавить раздел", () => form("Раздел"))}
            {all.map((r, i) => (
              <button
                key={i}
                onClick={() => {
                  set(i);
                  pick("");
                }}
              >
                <Folder />
                {r.name}
                <small>{r.products.length} поз.</small>
              </button>
            ))}
          </div>
        </>
      ) : (
        <>
          <div className="tb-row">
            <button onClick={() => set(-1)}>
              <ChevronLeft /> Все разделы
            </button>
            <h2>{s.name}</h2>
          </div>
          {canEdit && (
            <>
              <section>
                <h2>
                  Слайды
                  <button onClick={() => form("Слайд")}>
                    <Plus /> Слайд
                  </button>
                </h2>
                <div className="sc-rail">
                  {s.slides.map((v, i) => {
                    const a = assets.find((x) => x.id === v.id);
                    return (
                      <button key={i} onClick={() => form("Слайд", v.title, i)}>
                        {a?.kind === "video" ? (
                          <video muted playsInline src={a.url} />
                        ) : (
                          a && <img src={a.url} alt="" />
                        )}
                        {v.title} {v.price && formatKZT(+v.price)}
                      </button>
                    );
                  })}
                  {Array.from(
                    { length: Math.max(1, 4 - s.slides.length) },
                    (_, i) => (
                      <button
                        key={"s" + i}
                        className="sc-slot"
                        onClick={() => form("Слайд")}
                      >
                        <Plus />
                        Слайд {i + 1 + s.slides.length}
                        <small>Фото или видео</small>
                      </button>
                    ),
                  )}
                </div>
              </section>
              <section>
                <h2>
                  Категории
                  <button onClick={() => form("Категория")}>
                    <Plus /> Категория
                  </button>
                </h2>
                <div className="sc-rail sc-small">
                  {categories.map((v) => (
                    <button
                      key={v}
                      aria-pressed={category === v}
                      onClick={() => pick(category === v ? "" : v)}
                    >
                      {assets.some((a) => a.id === s.icons?.[v]) ? (
                        <img
                          src={assets.find((a) => a.id === s.icons?.[v])!.url}
                          alt=""
                        />
                      ) : (
                        <Folder />
                      )}
                      {v}
                    </button>
                  ))}
                  {Array.from(
                    { length: Math.max(1, 4 - categories.length) },
                    (_, i) => (
                      <button
                        key={i}
                        className="sc-slot"
                        onClick={() => form("Категория")}
                      >
                        <Plus />
                        Категория
                      </button>
                    ),
                  )}
                </div>
              </section>
            </>
          )}
          {[false, true].map((service) => {
            const name = service ? "Услуга" : "Товар",
              arr = rows.filter(
                (p) =>
                  (p.item_type === "service") === service &&
                  (!category || p.category === category),
              );
            return (
              <section key={name}>
                <h2>
                  {service ? "Услуги" : "Товары"}
                  {canEdit && (
                    <button onClick={() => product(service)}>
                      <Plus />
                      {name}
                    </button>
                  )}
                </h2>
                <div className="sc-grid">
                  {arr.map((p) => (
                    <button
                      key={p.id}
                      disabled={preview}
                      onClick={() => product(service, p.id)}
                    >
                      {getProductPhotos(p)[0] && (
                        <img src={getProductPhotos(p)[0]} alt="" />
                      )}
                      {p.name}
                      <strong>{formatKZT(p.price)}</strong>
                    </button>
                  ))}
                  {canEdit &&
                    Array.from(
                      { length: Math.max(1, 2 - arr.length) },
                      (_, i) => (
                        <button
                          key={i}
                          className="sc-slot"
                          onClick={() => product(service)}
                        >
                          <Plus />
                          {service ? "Добавить услугу" : "Добавить товар"}
                        </button>
                      ),
                    )}
                </div>
              </section>
            );
          })}
          {!canEdit &&
            sections.length > 0 &&
            rows.map((p) => (
              <label key={p.id}>
                {p.name}
                <select
                  value=""
                  onChange={async (e) => {
                    const n = +e.target.value;
                    if (
                      await persist(
                        sections.map((r, i) =>
                          i === n
                            ? { ...r, products: [...r.products, p.id] }
                            : r,
                        ),
                      )
                    )
                      set(n);
                  }}
                >
                  <option disabled value="">
                    Перенести в раздел
                  </option>
                  {sections.map((v, i) => (
                    <option key={i} value={i}>
                      {v.name}
                    </option>
                  ))}
                </select>
              </label>
            ))}
        </>
      )}
      <button className="sc-apps" onClick={apps}>
        <Store />
        Мои приложения
      </button>
      {["Товар", "Услуга"].includes(panel) ? (
        <VisualStorefrontEditor
          business={business}
          products={products}
          onProductsChange={onProductsChange}
          initialEditId={(pending && id) || undefined}
          initialOpenAddProduct={pending && !id}
          onConsumedInitialAdd={() => start(false)}
          productSheet={{
            close,
            error,
            service: panel === "Услуга",
            category,
            created: async (p) => {
              close();
              await patch({ products: [...s.products, p.id] }, p.id);
            },
          }}
          onNotice={() => close()}
          onError={warn}
        />
      ) : (
        panel && (
          <Sheet title={panel} close={close} busy={busy || saving}>
            <div className="sc tb-stack">
              {panel === "Категория" && (
                <label>
                  Загрузить иконку
                  <input
                    type="file"
                    accept="image/*"
                    onChange={(e) => upload(e.target.files?.[0])}
                  />
                </label>
              )}
              {panel === "Слайд" && (
                <>
                  <select value={ratio} onChange={(e) => size(+e.target.value)}>
                    {["Широкий", "Обычный", "Квадрат", "Портрет"].map(
                      (t, i) => (
                        <option key={t} value={i}>
                          {t}
                        </option>
                      ),
                    )}
                  </select>
                  <label>
                    Фото или видео
                    <input
                      type="file"
                      accept="image/*,video/*"
                      onChange={(e) => upload(e.target.files?.[0])}
                    />
                  </label>
                  <input
                    inputMode="numeric"
                    placeholder="Цена, ₸"
                    value={price}
                    onChange={(e) =>
                      cost(e.target.value.replace(/\D/g, "").slice(0, 10))
                    }
                  />
                </>
              )}
              <input
                aria-label="Название"
                placeholder="Название"
                maxLength={60}
                value={text}
                onChange={(e) => input(e.target.value)}
              />
              {panel === "Раздел" && (
                <div className="ta-strip">
                  {["Автозапчасти", "Цветы", "Одежда", "Кафе", "Услуги"].map(
                    (v) => (
                      <button key={v} onClick={() => input(v)}>
                        {v}
                      </button>
                    ),
                  )}
                </div>
              )}
              {status}
              <button
                className="sc-apps"
                disabled={busy || saving}
                onClick={async () => {
                  lock(true);
                  try {
                    await submit();
                  } catch {
                    warn("Не удалось сохранить");
                  } finally {
                    lock(false);
                  }
                }}
              >
                {slide >= 0 ? "Сохранить" : "Добавить"}
              </button>
              {slide >= 0 && (
                <button
                  disabled={busy || saving}
                  onClick={() =>
                    patch({ slides: s.slides.filter((_, i) => i !== slide) })
                  }
                >
                  Удалить слайд
                </button>
              )}
            </div>
          </Sheet>
        )
      )}
    </div>
  );
}
