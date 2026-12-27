"use client";
import { useEffect, useState, type ChangeEvent, type ReactNode } from "react";
import {
  Box,
  Folder,
  Images,
  Layers,
  Plus,
  SlidersHorizontal,
  Wrench,
} from "lucide-react";
import { getSupabaseClient } from "@/lib/supabaseClient";
import { uploadSlideMedia } from "@/lib/uploadSlideMedia";
import { getProductPhotos } from "@/lib/storeProduct";
import { formatKZT } from "@/lib/format";
import {
  copyParameter,
  emptyVariants,
  parseVariantConfig,
  rebuildVariants,
  variantLabel,
  type Parameter,
  type Variant,
  type VariantConfig,
} from "@/lib/catalogVariants";
import type { Section, Slide } from "@/lib/catalogSections";
import type { Product } from "@/lib/types";
import { PurchaseDetails } from "@/components/pwa/PurchaseDetails";
import { useSections } from "./SectionLibrary";
import type { LibraryContext } from "./AppCatalog";
import "./catalogV2.css";

const tabs = [
  { title: "Товары", icon: Box },
  { title: "Услуги", icon: Wrench },
  { title: "Категории", icon: Layers },
  { title: "Слайды", icon: Images },
];
const unfiled = "Без раздела";
type Destination = "editor" | "templates" | "pick";
type Screen =
  "catalog" | Destination | "parameter" | "variants" | "preview" | "folders";
type Material = {
  folder: string;
  name: string;
  asset?: string;
  slide?: Slide;
  original?: string;
  originalFolder?: string;
  description?: string;
  index?: number;
};
type Placement = { id: string; name: string; selected: string[] };

async function request(path: string, business: string, body?: unknown) {
  const {
    data: { session },
  } = await getSupabaseClient().auth.getSession();
  if (!session) throw Error("Войдите в кабинет повторно.");
  const r = await fetch("/api/dashboard/" + path, {
    method: body === undefined ? "GET" : "POST",
    cache: "no-store",
    headers: {
      Authorization: "Bearer " + session.access_token,
      "X-Tiyin-Business": business,
      "Content-Type": "application/json",
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await r.json();
  if (!r.ok)
    throw Error(
      typeof data.error === "string" &&
        !["rejected", "unavailable", "revision_conflict"].includes(data.error)
        ? data.error
        : r.status === 409
          ? "Данные изменились. Откройте карточку повторно."
          : "Не удалось выполнить запрос.",
    );
  return data;
}
function Photo({
  url,
  video,
  large = false,
}: {
  url?: string;
  video?: boolean;
  large?: boolean;
}) {
  return (
    <div className={"cv-photo" + (large ? " cv-photo-large" : "")}>
      {url ? (
        video ? (
          <video src={url} controls={large} muted playsInline />
        ) : (
          <img src={url} alt="" />
        )
      ) : (
        <Images />
      )}
    </div>
  );
}
function Field({ title, children }: { title: string; children: ReactNode }) {
  return (
    <label>
      {title}
      {children}
    </label>
  );
}
function NumberField({
  title,
  value,
  change,
  max = 100000000,
}: {
  title: string;
  value: number | undefined | null;
  change: (n: number | undefined) => void;
  max?: number;
}) {
  return (
    <Field title={title}>
      <input
        type="number"
        min={0}
        max={max}
        value={value ?? ""}
        onChange={(e) =>
          change(
            e.target.value === ""
              ? undefined
              : Math.min(max, Math.max(0, Math.trunc(+e.target.value || 0))),
          )
        }
      />
    </Field>
  );
}
function CardButton({
  children,
  onClick,
}: {
  children: ReactNode;
  onClick: () => void;
}) {
  return (
    <button type="button" className="cv-card" onClick={onClick}>
      {children}
    </button>
  );
}
function FolderSelect({
  names,
  value,
  onChange,
}: {
  names: string[];
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <select value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">Без раздела</option>
      {names.map((n) => (
        <option key={n}>{n}</option>
      ))}
    </select>
  );
}

export function CatalogV2({
  library,
  apps,
  preview,
  onChange,
}: {
  library: LibraryContext;
  apps: () => void;
  preview: boolean;
  onChange?: () => void;
}) {
  const { products, business, onProductsChange } = library;
  const lib = useSections(business.id, !preview);
  const [tab, setTab] = useState(0),
    [screen, show] = useState<Screen>("catalog");
  const [query, search] = useState(""),
    [folderFilter, filter] = useState("*");
  const [draft, edit] = useState<Product | null>(null),
    [folder, setFolder] = useState("");
  const [material, setMaterial] = useState<Material | null>(null);
  const [revision, setRevision] = useState({
    revision: 0,
    parameters: [] as Parameter[],
  });
  const [param, setParam] = useState({
    index: -1,
    name: "",
    values: "",
    save: true,
    origin: "editor" as Destination,
  });
  const [sectionName, setSectionName] = useState("");
  const [notice, notify] = useState(""),
    [failure, fail] = useState(""),
    [busy, lock] = useState(false);
  const [placements, setPlacements] = useState<Placement[]>([]);
  const [publishTo, setPublishTo] = useState<string[]>([]);
  const [optionsReady, setOptionsReady] = useState(false);
  const [productOptions, setProductOptions] = useState<
    Record<string, Partial<Product>>
  >({});
  const [placementDirty, markPlacement] = useState(false),
    [placementReady, placementLoaded] = useState(false);
  const [activeMedia, setActiveMedia] = useState<{
    url: string;
    video: boolean;
  }>();
  const [templateError, setTemplateError] = useState("");
  const [placementError, setPlacementError] = useState("");
  const names = lib.sections.map((s) => s.name).filter((n) => n !== unfiled);
  const sectionFor = (id: string) =>
    lib.sections.find((s) => s.products.includes(id))?.name ?? unfiled;
  const config = draft?.catalog_variants ?? emptyVariants;
  const asset = (id?: string) => lib.assets.find((a) => a.id === id);
  const categories = lib.sections.flatMap((s) =>
    s.categories.map((name) => ({
      name,
      folder: s.name,
      asset: s.icons?.[name],
      description: s.descriptions?.[name],
    })),
  );
  const slides = lib.sections.flatMap((s) =>
    s.slides.map((slide, index) => ({
      name: slide.title || "Слайд",
      folder: s.name,
      asset: slide.id,
      slide,
      description: slide.description,
      index,
    })),
  );
  const rowProducts = products.filter((p) =>
    p.item_type === "service" ? tab === 1 : tab === 0,
  );
  const counts = [
    products.filter((p) => p.item_type !== "service").length,
    products.filter((p) => p.item_type === "service").length,
    categories.length,
    slides.length,
  ];

  function go(next: Screen) {
    fail("");
    notify("");
    show(next);
  }
  async function act(job: () => Promise<void>) {
    if (busy) return;
    lock(true);
    fail("");
    try {
      await job();
    } catch (e) {
      fail(e instanceof Error ? e.message : "Не удалось сохранить");
    } finally {
      lock(false);
    }
  }
  useEffect(() => {
    if (preview) return;
    let live = true;
    request("catalog", business.id)
      .then((value) => {
        if (live) setRevision(value);
      })
      .catch(() => {
        if (live) setTemplateError("Библиотека параметров недоступна");
      });
    request("catalog?action=products", business.id)
      .then((options: Product[]) => {
        if (!live) return;
        const index = new Map(options.map((o) => [o.id, o]));
        setProductOptions(Object.fromEntries(index));
        setOptionsReady(true);
      })
      .catch(() => {
        if (live)
          fail("Не удалось загрузить параметры товаров. Обновите каталог.");
      });
    request("apps?action=list", business.id)
      .then(async (list) => {
        const entries = Array.isArray(list) ? list : [];
        const items = await Promise.all(
          entries
            .filter((a: Placement & { legacy?: boolean }) => !a.legacy)
            .map(async (a: Placement) => {
              const data = await request(
                "apps?action=catalog&id=" + encodeURIComponent(a.id),
                business.id,
              );
              return { id: a.id, name: a.name, selected: data.selected };
            }),
        );
        if (live) {
          setPlacements(items);
          placementLoaded(true);
        }
      })
      .catch(() => {
        if (live) setPlacementError("Не удалось загрузить витрины");
      });
    return () => {
      live = false;
    };
  }, [business.id, preview]);

  function startProduct(p?: Product) {
    if (!optionsReady && !preview) {
      fail("Дождитесь загрузки параметров товаров.");
      return;
    }
    if (p) p = { ...p, ...productOptions[p.id] };
    setMaterial(null);
    setFolder(
      p && sectionFor(p.id) !== unfiled
        ? sectionFor(p.id)
        : folderFilter !== "*" && folderFilter !== unfiled
          ? folderFilter
          : "",
    );
    edit(
      p
        ? { ...p, catalog_variants: parseVariantConfig(p.catalog_variants) }
        : {
            id: "",
            business_id: business.id,
            name: "",
            description: "",
            price: 0,
            category: "",
            item_type: tab === 1 ? "service" : "product",
            is_available: true,
            catalog_variants: null,
          },
    );
    setPublishTo(
      placements.filter((a) => p && a.selected.includes(p.id)).map((a) => a.id),
    );
    markPlacement(false);
    go("editor");
  }
  function startMaterial(entry?: Material) {
    edit(null);
    setActiveMedia(undefined);
    setMaterial(
      entry
        ? { ...entry, original: entry.name, originalFolder: entry.folder }
        : { folder: folderFilter === "*" ? unfiled : folderFilter, name: "" },
    );
    go("editor");
  }
  function start() {
    if (tab < 2) startProduct();
    else startMaterial();
  }
  const update = (diff: Partial<Product>) =>
    edit((old) => (old ? { ...old, ...diff } : old));
  const matches = (name: string, parent: string) =>
    (folderFilter === "*" || folderFilter === parent) &&
    name.toLocaleLowerCase("ru").includes(query.trim().toLocaleLowerCase("ru"));

  async function writeSections(next: Section[]) {
    if (!(await lib.load(next)))
      throw Error(
        "Не удалось сохранить разделы. Проверьте соединение и актуальность каталога.",
      );
    onChange?.();
  }
  function arrange(
    rows: Section[],
    name: string,
    handler: (s: Section) => Section,
  ) {
    const row = rows.find((s) => s.name === name);
    return row
      ? rows.map((s) => (s === row ? handler(s) : s))
      : [...rows, handler({ name, products: [], categories: [], slides: [] })];
  }
  async function saveProduct() {
    if (!draft || !draft.name.trim()) throw Error("Введите название");
    if (
      draft.old_price !== null &&
      draft.old_price !== undefined &&
      draft.old_price <= draft.price
    )
      throw Error("Прежняя цена должна быть выше текущей");
    const vars = parseVariantConfig(config);
    if (!vars) throw Error("Проверьте параметры и варианты");
    const original = products.find((p) => p.id === draft.id);
    const old = original
      ? { ...original, ...productOptions[original.id] }
      : undefined;
    const { id, business_id, ...rest } = draft;
    const payload = {
      name: rest.name.trim(),
      description: rest.description,
      category: rest.category,
      price: rest.price,
      item_type: rest.item_type,
      is_available: old?.is_available ?? false,
      catalog_pwa_available: rest.catalog_pwa_available ?? rest.is_available,
      image_url: rest.image_url ?? "",
      gallery_urls: rest.gallery_urls ?? [],
      duration_label: rest.duration_label ?? "",
      old_price: rest.old_price ?? null,
      cashback_percent: rest.cashback_percent ?? 0,
      badges: rest.badges ?? [],
      catalog_variants: vars.parameters.length ? vars : null,
      business_id,
    };
    if (!optionsReady) throw Error("Дождитесь загрузки параметров товаров");
    const saved = (await request("catalog", business.id, {
      action: "product",
      id: id || null,
      card: {
        ...payload,
        expected_variants: old?.catalog_variants ?? null,
        expected_available: old?.catalog_pwa_available ?? null,
      },
    })) as Product;
    setProductOptions((old) => ({
      ...old,
      [saved.id]: {
        catalog_variants: saved.catalog_variants,
        catalog_pwa_available: saved.catalog_pwa_available,
      },
    }));
    onProductsChange((list) => [
      saved,
      ...list.filter((p) => p.id !== saved.id),
    ]);
    edit(saved);
    onChange?.();
    if ((folder || unfiled) !== sectionFor(saved.id)) {
      const clean = lib.sections.map((s) => ({
        ...s,
        products: s.products.filter((p) => p !== saved.id),
      }));
      if (folder)
        await writeSections(
          arrange(clean, folder, (s) => ({
            ...s,
            products: [...s.products, saved.id],
          })),
        );
      else await writeSections(clean);
    }
    if (placementDirty) {
      const updated = [];
      for (const a of placements) {
        const was = a.selected.includes(saved.id),
          want = publishTo.includes(a.id);
        if (was === want) {
          updated.push(a);
          continue;
        }
        const current = await request(
          "apps?action=catalog&id=" + a.id,
          business.id,
        );
        const selected = current.selected.filter((p: string) => p !== saved.id);
        if (want) selected.push(saved.id);
        const next = await request("apps", business.id, {
          action: "arrange",
          id: a.id,
          expected: current.selected,
          selected,
        });
        updated.push({ ...a, selected: next.selected });
      }
      setPlacements(updated);
    }
    show("catalog");
    notify("Карточка сохранена в каталоге");
  }

  async function saveMaterial() {
    if (!material || !material.name.trim()) throw Error("Введите название");
    const name = material.name.trim();
    const key = material.folder || unfiled;
    const previous = material.original;
    const originalFolder = material.originalFolder;
    if (tab === 2) {
      if (
        categories.some(
          (c) =>
            c.name.toLowerCase() === name.toLowerCase() && c.name !== previous,
        )
      )
        throw Error("Категория с таким названием уже есть");
      const categoryId = lib.sections.find((s) => s.name === originalFolder)
        ?.categoryIds?.[previous ?? ""];
      if (
        previous && !categoryId &&
        name !== previous &&
        products.some((p) => p.category === previous)
      )
        throw Error("Сначала перенесите товары из этой категории");
      const clean = lib.sections.map((s) => {
        if (s.name !== originalFolder || !previous) return s;
        const icons = { ...s.icons };
        const categoryIds = { ...s.categoryIds };
        delete categoryIds[previous];
        delete icons[previous];
        const descriptions = { ...s.descriptions };
        delete descriptions[previous];
        return {
          ...s,
          categories: s.categories.filter((c) => c !== previous),
          categoryIds,
          descriptions,
          icons,
        };
      });
      await writeSections(
        arrange(clean, key, (s) => ({
          ...s,
          categories: [...s.categories, name],
          categoryIds: {
            ...s.categoryIds,
            ...(categoryId ? { [name]: categoryId } : {}),
          },
          descriptions: {
            ...s.descriptions,
            ...(material.description ? { [name]: material.description } : {}),
          },
          icons: {
            ...s.icons,
            ...(material.asset ? { [name]: material.asset } : {}),
          },
        })),
      );
    } else {
      if (!material.asset) throw Error("Загрузите фото или видео");
      const clean = lib.sections.map((s) =>
        s.name === originalFolder
          ? { ...s, slides: s.slides.filter((_, i) => i !== material.index) }
          : s,
      );
      const slide = {
        id: material.asset,
        key: material.slide?.key ?? crypto.randomUUID(),
        description: material.description ?? "",
        title: name,
        price: material.slide?.price ?? "",
        ratio: material.slide?.ratio ?? 1,
      };
      await writeSections(
        arrange(clean, key, (s) => ({ ...s, slides: [...s.slides, slide] })),
      );
    }
    show("catalog");
    notify("Карточка сохранена в каталоге");
  }
  async function remove() {
    if (!window.confirm("Удалить карточку из каталога?")) return;
    if (draft?.id) {
      const result = await getSupabaseClient()
        .from("products")
        .delete()
        .eq("id", draft.id)
        .eq("business_id", business.id)
        .select("id")
        .maybeSingle();
      if (result.error || !result.data)
        throw Error("Не удалось удалить карточку");
      onProductsChange((list) => list.filter((p) => p.id !== draft.id));
      if (lib.sections.some((s) => s.products.includes(draft.id)))
        await writeSections(
          lib.sections.map((s) => ({
            ...s,
            products: s.products.filter((id) => id !== draft.id),
          })),
        );
    } else if (material?.original) {
      if (tab === 2 && products.some((p) => p.category === material.original))
        throw Error("Сначала перенесите товары из этой категории");
      await writeSections(
        lib.sections.map((s) => {
          if (s.name !== material.originalFolder) return s;
          if (tab === 3)
            return {
              ...s,
              slides: s.slides.filter((_, i) => i !== material.index),
            };
          const icons = { ...s.icons };
          const categoryIds = { ...s.categoryIds };
          delete categoryIds[material.original!];
          delete icons[material.original!];
          const descriptions = { ...s.descriptions };
          delete descriptions[material.original!];
          return {
            ...s,
            icons,
            categories: s.categories.filter((v) => v !== material.original),
            categoryIds,
            descriptions,
          };
        }),
      );
    }
    show("catalog");
    notify("Карточка удалена");
  }

  function mediaUpload(
    e: ChangeEvent<HTMLInputElement>,
    use: (url: string, assetId: string, video: boolean) => void,
    allowVideo = false,
  ) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    void act(async () => {
      if (!allowVideo && !file.type.startsWith("image/"))
        throw Error("Выберите фотографию");
      const r = await uploadSlideMedia({ businessId: business.id, file });
      if (!r.url || r.error)
        throw Error(r.error || "Не удалось загрузить медиа");
      const id =
        (r.mediaType === "video" ? "v_" : "s_") +
        r.url.split("/").pop()!.split("?")[0].replace(".", "_");
      use(r.url, id, r.mediaType === "video");
      void lib.load();
    });
  }
  async function writeTemplates(parameters: Parameter[]) {
    const next = await request("catalog", business.id, {
      parameters,
      expected: revision.revision,
    });
    setRevision(next);
  }
  function openParameter(index: number, origin: Destination) {
    const p = (origin === "editor" ? config.parameters : revision.parameters)[
      index
    ];
    setParam({
      index,
      origin,
      name: p?.name ?? "",
      values: p?.values.map((v) => v.label).join(", ") ?? "",
      save: true,
    });
    go("parameter");
  }
  function withParameter(next: Parameter[], previous = config) {
    if (next.length > 5 || next.reduce((n, p) => n * p.values.length, 1) > 100)
      throw Error("Разрешено до 5 параметров и 100 комбинаций на карточку");
    if (new Set(next.map((p) => p.name.toLowerCase())).size !== next.length)
      throw Error("Параметр с таким названием уже добавлен");
    const changed = rebuildVariants(next, previous);
    if (!parseVariantConfig(changed))
      throw Error("Проверьте названия и значения параметров");
    return changed;
  }
  async function saveParameter() {
    const name = param.name.trim();
    const values = [
      ...new Set(
        param.values
          .split(/[,\n]/)
          .map((v) => v.trim())
          .filter(Boolean),
      ),
    ];
    if (!name || !values.length || values.length > 30)
      throw Error("Введите название и до 30 значений");
    const original = (
      param.origin === "editor" ? config.parameters : revision.parameters
    )[param.index];
    const p = {
      id: original?.id ?? crypto.randomUUID(),
      name,
      values: values.map((label) => ({
        id:
          original?.values.find((v) => v.label === label)?.id ??
          crypto.randomUUID(),
        label,
      })),
    };
    if (param.origin === "editor") {
      const rows = config.parameters.map((v, i) => (i === param.index ? p : v));
      if (!original) rows.push(p);
      const next = withParameter(rows);
      if (param.save) {
        const tpl = copyParameter(p);
        await writeTemplates([
          ...revision.parameters.filter(
            (v) => v.name.toLowerCase() !== name.toLowerCase(),
          ),
          tpl,
        ]);
      }
      update({ catalog_variants: next });
    } else {
      const next = revision.parameters.filter(
        (v, i) =>
          i !== param.index && v.name.toLowerCase() !== name.toLowerCase(),
      );
      await writeTemplates([...next, p]);
    }
    go(param.origin);
  }
  function changeVariant(id: string, patch: Partial<Variant>) {
    update({
      catalog_variants: {
        ...config,
        variants: config.variants.map((v) =>
          v.id === id ? { ...v, ...patch } : v,
        ),
      },
    });
  }
  const back = (title: string, target: Screen = "catalog") => (
    <>
      <button onClick={() => go(target)}>‹ Назад</button>
      <h1>{title}</h1>
    </>
  );
  const uploadInput = (
    label: string,
    onFile: (e: ChangeEvent<HTMLInputElement>) => void,
    video = false,
  ) => (
    <Field title={label}>
      <input
        type="file"
        disabled={busy || preview}
        accept={
          video ? "image/*,video/mp4,video/webm,video/quicktime" : "image/*"
        }
        onChange={onFile}
      />
    </Field>
  );
  const chips = (p: Parameter) => (
    <div className="cv-chips">
      {p.values.map((v) => (
        <span key={v.id}>{v.label}</span>
      ))}
    </div>
  );
  const productStatus = (id: string) => {
    const count = placements.filter((a) => a.selected.includes(id)).length;
    return count
      ? "На витринах · " + count
      : placementReady
        ? "Не опубликовано"
        : "Размещение не загружено";
  };
  const addButton = (
    <button
      className="cv-empty"
      disabled={preview || (!lib.revision && !!lib.error)}
      onClick={start}
    >
      ＋ Добавить
    </button>
  );
  return (
    <div className="cv2" aria-label="Каталог TIYIN">
      {notice && (
        <p role="status" className="cv-notice">
          {notice}
        </p>
      )}
      {(failure || lib.error) && (
        <p role="alert" className="cv-error">
          {failure || lib.error}
        </p>
      )}
      {screen === "catalog" && (
        <>
          <div className="cv-row">
            <h1>Каталог</h1>
            <button className="cv-primary" disabled={preview} onClick={start}>
              ＋ Создать
            </button>
          </div>
          <div className="cv-grid cv-tiles">
            {tabs.map(({ title, icon: Icon }, i) => (
              <button
                key={title}
                className="cv-tile"
                aria-pressed={tab === i}
                onClick={() => {
                  setTab(i);
                  search("");
                }}
              >
                <span className="cv-row">
                  <Icon />
                  <b>{counts[i]}</b>
                </span>
                <br />
                {title}
              </button>
            ))}
          </div>
          <div className="cv-panel">
            <input
              type="search"
              aria-label="Поиск в каталоге"
              placeholder="Поиск в каталоге"
              value={query}
              onChange={(e) => search(e.target.value)}
            />
            <div className="cv-row cv-apps">
              <select
                aria-label="Разделы каталога"
                value={folderFilter}
                onChange={(e) => filter(e.target.value)}
              >
                <option value="*">Все разделы</option>
                {names.map((name) => (
                  <option key={name}>{name}</option>
                ))}
                <option>{unfiled}</option>
              </select>
              <button disabled={preview} onClick={() => go("folders")}>
                ＋ Раздел
              </button>
            </div>
          </div>
          <h2>{tabs[tab].title}</h2>
          <div className="cv-grid">
            {tab < 2 &&
              rowProducts
                .filter((p) => matches(p.name, sectionFor(p.id)))
                .map((p) => (
                  <CardButton key={p.id} onClick={() => startProduct(p)}>
                    <Photo url={getProductPhotos(p)[0]} />
                    <strong>{p.name}</strong>
                    <span className="cv-price">{formatKZT(p.price)}</span>
                    <span className="cv-muted">
                      {(
                        productOptions[p.id]?.catalog_variants ??
                        p.catalog_variants
                      )?.parameters.length ?? 0}{" "}
                      параметров · {productStatus(p.id)}
                    </span>
                  </CardButton>
                ))}
            {tab >= 2 &&
              (tab === 2 ? categories : slides)
                .filter((m) => matches(m.name, m.folder))
                .map((m, index) => (
                  <CardButton
                    key={m.folder + ":" + m.name + ":" + index}
                    onClick={() => startMaterial(m)}
                  >
                    <Photo
                      url={asset(m.asset)?.url}
                      video={asset(m.asset)?.kind === "video"}
                    />
                    <strong>{m.name}</strong>
                  </CardButton>
                ))}
            {addButton}
          </div>
          <div className="cv-panel cv-apps">
            <button className="cv-wide" onClick={() => go("templates")}>
              <SlidersHorizontal size={15} /> Мои параметры ›
            </button>
            <button className="cv-wide" onClick={apps}>
              Мои приложения ›
            </button>
          </div>
        </>
      )}
      {screen === "folders" && (
        <>
          {back("Мои разделы")}
          <div className="cv-panel">
            {names.map((name) => (
              <p key={name}>
                <Folder size={15} /> {name}
              </p>
            ))}
            <Field title="Название раздела">
              <input
                maxLength={60}
                value={sectionName}
                onChange={(e) => setSectionName(e.target.value)}
              />
            </Field>
            <button
              className="cv-primary cv-wide"
              disabled={busy || preview || !sectionName.trim()}
              onClick={() =>
                void act(async () => {
                  const name = sectionName.trim();
                  if (
                    name.toLowerCase() === unfiled.toLowerCase() ||
                    names.some((n) => n.toLowerCase() === name.toLowerCase())
                  )
                    throw Error("Выберите другое название");
                  await writeSections([
                    ...lib.sections,
                    { name, products: [], categories: [], slides: [] },
                  ]);
                  setSectionName("");
                  filter(name);
                  go("catalog");
                })
              }
            >
              Создать раздел
            </button>
          </div>
        </>
      )}
      {screen === "editor" && draft && (
        <>
          {back(draft.id ? "Редактирование" : "Новая карточка")}
          <div className="cv-panel">
            <Photo large url={getProductPhotos(draft)[0]} />
            {uploadInput("Загрузить фотографию", (e) =>
              mediaUpload(e, (url) =>
                update({
                  image_url: draft.image_url || url,
                  gallery_urls: draft.image_url
                    ? [...getProductPhotos(draft).slice(1), url].slice(0, 19)
                    : [],
                }),
              ),
            )}
            <div className="cv-inline">
              {getProductPhotos(draft).map((url, i) => (
                <div key={url}>
                  <img
                    src={url}
                    alt={"Фото " + (i + 1)}
                    className="cv-small-photo"
                  />
                  <button
                    aria-label={"Удалить фото " + (i + 1)}
                    onClick={() => {
                      const next = getProductPhotos(draft).filter(
                        (p) => p !== url,
                      );
                      update({
                        image_url: next[0] ?? "",
                        gallery_urls: next.slice(1),
                      });
                    }}
                  >
                    ×
                  </button>
                </div>
              ))}
            </div>
            <Field title="Название">
              <input
                maxLength={200}
                value={draft.name}
                onChange={(e) => update({ name: e.target.value })}
              />
            </Field>
            <NumberField
              title="Цена, ₸"
              value={draft.price}
              change={(price) => update({ price: price ?? 0 })}
            />
            <Field title="Описание">
              <textarea
                maxLength={5000}
                value={draft.description}
                onChange={(e) => update({ description: e.target.value })}
              />
            </Field>
            <Field title="Раздел каталога">
              <FolderSelect
                names={names}
                value={folder}
                onChange={(value) => {
                  setFolder(value);
                  update({ category: "" });
                }}
              />
            </Field>
            <Field title="Моя категория">
              <select
                value={draft.category}
                onChange={(e) => update({ category: e.target.value })}
              >
                <option value="">Без категории</option>
                {[
                  ...new Set([
                    ...categories
                      .filter((c) => c.folder === (folder || unfiled))
                      .map((c) => c.name),
                    ...(draft.category ? [draft.category] : []),
                  ]),
                ].map((name) => (
                  <option key={name}>{name}</option>
                ))}
              </select>
            </Field>
            <details>
              <summary>Скидка, кешбэк и наличие</summary>
              <NumberField
                title="Прежняя цена, ₸"
                value={draft.old_price}
                change={(old_price) => update({ old_price: old_price ?? null })}
              />
              <NumberField
                title="Кешбэк, %"
                value={draft.cashback_percent}
                max={100}
                change={(cashback_percent) => update({ cashback_percent })}
              />
              {draft.item_type === "service" && (
                <Field title="Длительность">
                  <input
                    value={draft.duration_label ?? ""}
                    onChange={(e) => update({ duration_label: e.target.value })}
                  />
                </Field>
              )}
              <div className="cv-inline">
                {[
                  ["hit", "Хит"],
                  ["new", "Новинка"],
                  ["in_stock", "В наличии"],
                  ["discount", "Скидка"],
                ].map(([key, label]) => (
                  <label className="cv-check" key={key}>
                    <input
                      type="checkbox"
                      checked={
                        (draft.badges as string[] | undefined)?.includes(key) ??
                        false
                      }
                      onChange={(e) =>
                        update({
                          badges: e.target.checked
                            ? [...(draft.badges ?? []), key]
                            : (draft.badges ?? []).filter((v) => v !== key),
                        })
                      }
                    />
                    {label}
                  </label>
                ))}
              </div>
              <label className="cv-check">
                <input
                  type="checkbox"
                  checked={draft.catalog_pwa_available ?? draft.is_available}
                  onChange={(e) =>
                    update({ catalog_pwa_available: e.target.checked })
                  }
                />{" "}
                Позиция доступна
              </label>
            </details>
          </div>
          <div className="cv-panel">
            <h2>Параметры выбора</h2>
            <small className="cv-muted">
              Необязательно. Покупатель увидит варианты как кнопки.
            </small>
            {config.parameters.map((p, i) => (
              <div className="cv-rule" key={p.id}>
                <div className="cv-row">
                  <strong>{p.name}</strong>
                  <button onClick={() => openParameter(i, "editor")}>
                    Изменить
                  </button>
                  <button
                    aria-label={"Удалить параметр " + p.name}
                    onClick={() =>
                      update({
                        catalog_variants: withParameter(
                          config.parameters.filter((_, j) => j !== i),
                        ),
                      })
                    }
                  >
                    ×
                  </button>
                </div>
                {chips(p)}
              </div>
            ))}
            <button
              className="cv-wide"
              onClick={() => openParameter(-1, "editor")}
            >
              ＋ Добавить параметр
            </button>
            <button className="cv-wide" onClick={() => go("pick")}>
              Выбрать из моих параметров
            </button>
          </div>
          {config.parameters.length > 0 && (
            <div className="cv-panel">
              <h2>Настройки вариантов</h2>
              <small className="cv-muted">
                Свои цены, фотографии и остатки
              </small>
              <button className="cv-wide" onClick={() => go("variants")}>
                Настроить варианты
              </button>
            </div>
          )}
          <div className="cv-panel">
            <h2>Витрины</h2>
            {placementError && <p className="cv-muted">{placementError}</p>}
            {!placements.length && !placementError && (
              <p className="cv-muted">Здесь появятся приложения бизнеса</p>
            )}
            {placements.map((a) => (
              <label className="cv-check" key={a.id}>
                <input
                  type="checkbox"
                  checked={publishTo.includes(a.id)}
                  onChange={(e) => {
                    markPlacement(true);
                    setPublishTo((old) =>
                      e.target.checked
                        ? [...old, a.id]
                        : old.filter((v) => v !== a.id),
                    );
                  }}
                />
                {a.name}
              </label>
            ))}
          </div>
          <div className="cv-row">
            <button onClick={() => go("preview")}>Предпросмотр</button>
            <button
              className="cv-primary"
              disabled={busy || preview}
              onClick={() => void act(saveProduct)}
            >
              Сохранить
            </button>
          </div>
          {draft.id && (
            <button
              className="cv-wide"
              disabled={busy || preview}
              onClick={() => void act(remove)}
            >
              Удалить карточку
            </button>
          )}
        </>
      )}
      {screen === "editor" && material && (
        <>
          {back(material.original ? "Редактирование" : "Новая карточка")}
          <div className="cv-panel">
            <Photo
              large
              url={activeMedia?.url ?? asset(material.asset)?.url}
              video={
                activeMedia?.video ?? asset(material.asset)?.kind === "video"
              }
            />
            {uploadInput(
              tab === 3 ? "Загрузить фото или видео" : "Загрузить фотографию",
              (e) =>
                mediaUpload(
                  e,
                  (url, id, video) => {
                    setActiveMedia({ url, video });
                    setMaterial({ ...material, asset: id });
                  },
                  tab === 3,
                ),
              tab === 3,
            )}
            <Field title="Название">
              <input
                maxLength={60}
                value={material.name}
                onChange={(e) =>
                  setMaterial({ ...material, name: e.target.value })
                }
              />
            </Field>
            <Field title="Раздел каталога">
              <FolderSelect
                names={names}
                value={material.folder === unfiled ? "" : material.folder}
                onChange={(folder) => setMaterial({ ...material, folder })}
              />
            </Field>
            <Field title="Описание">
              <textarea
                maxLength={500}
                value={material.description ?? ""}
                onChange={(e) =>
                  setMaterial({ ...material, description: e.target.value })
                }
              />
            </Field>
            {tab === 3 && (
              <Field title="Формат">
                <select
                  value={material.slide?.ratio ?? 1}
                  onChange={(e) =>
                    setMaterial({
                      ...material,
                      slide: {
                        id: material.slide?.id ?? "",
                        title: material.name,
                        price: material.slide?.price ?? "",
                        ratio: +e.target.value,
                      },
                    })
                  }
                >
                  {["Широкий", "Обычный", "Квадрат", "Портрет"].map(
                    (name, i) => (
                      <option key={i} value={i}>
                        {name}
                      </option>
                    ),
                  )}
                </select>
              </Field>
            )}
          </div>
          <button
            className="cv-primary cv-wide"
            disabled={busy || preview}
            onClick={() => void act(saveMaterial)}
          >
            Сохранить
          </button>
          {material.original && (
            <button
              className="cv-wide"
              disabled={busy || preview}
              onClick={() => void act(remove)}
            >
              Удалить карточку
            </button>
          )}
        </>
      )}
      {(screen === "templates" || screen === "pick") && (
        <>
          {back(
            screen === "pick" ? "Выбрать параметр" : "Мои параметры",
            screen === "pick" ? "editor" : "catalog",
          )}
          {templateError && <p role="alert">{templateError}</p>}
          {revision.parameters.map((p, index) => (
            <div className="cv-panel" key={p.id}>
              <div className="cv-row">
                <strong>{p.name}</strong>
                {screen === "pick" ? (
                  <button
                    onClick={() =>
                      void act(async () => {
                        update({
                          catalog_variants: withParameter([
                            ...config.parameters,
                            copyParameter(p),
                          ]),
                        });
                        go("editor");
                      })
                    }
                  >
                    ＋
                  </button>
                ) : (
                  <>
                    <button onClick={() => openParameter(index, "templates")}>
                      Изменить
                    </button>
                    <button
                      aria-label={"Удалить шаблон " + p.name}
                      onClick={() =>
                        void act(async () => {
                          await writeTemplates(
                            revision.parameters.filter((v) => v.id !== p.id),
                          );
                        })
                      }
                    >
                      ×
                    </button>
                  </>
                )}
              </div>
              {chips(p)}
            </div>
          ))}
          <button
            className="cv-primary cv-wide"
            onClick={() => openParameter(-1, screen)}
          >
            ＋ Создать параметр
          </button>
        </>
      )}
      {screen === "parameter" && (
        <>
          {back("Параметр выбора", param.origin)}
          <div className="cv-panel">
            <Field title="Название параметра">
              <input
                placeholder="Например, длина"
                maxLength={60}
                value={param.name}
                onChange={(e) => setParam({ ...param, name: e.target.value })}
              />
            </Field>
            <Field title="Значения через запятую">
              <textarea
                value={param.values}
                onChange={(e) => setParam({ ...param, values: e.target.value })}
              />
            </Field>
            {param.origin === "editor" && (
              <label className="cv-check">
                <input
                  type="checkbox"
                  checked={param.save}
                  onChange={(e) =>
                    setParam({ ...param, save: e.target.checked })
                  }
                />{" "}
                Сохранить в моих параметрах
              </label>
            )}
            <button
              className="cv-primary cv-wide"
              disabled={busy || preview}
              onClick={() => void act(saveParameter)}
            >
              Сохранить параметр
            </button>
          </div>
        </>
      )}
      {screen === "variants" && draft && (
        <>
          {back("Варианты товара", "editor")}
          {config.variants.map((v) => (
            <div className="cv-panel" key={v.id}>
              <strong>{variantLabel(config, v).join(" / ")}</strong>
              <div className="cv-grid">
                <NumberField
                  title="Цена, ₸"
                  value={v.price}
                  change={(price) => changeVariant(v.id, { price })}
                />
                <NumberField
                  title="Остаток"
                  value={v.stock}
                  max={1e7}
                  change={(stock) => changeVariant(v.id, { stock })}
                />
              </div>
              {v.photo && (
                <div className="cv-inline">
                  <img
                    src={v.photo}
                    className="cv-small-photo"
                    alt="Фото варианта"
                  />
                  <button
                    onClick={() => changeVariant(v.id, { photo: undefined })}
                  >
                    Убрать фото
                  </button>
                </div>
              )}
              {uploadInput("Фото варианта", (e) =>
                mediaUpload(e, (photo) => changeVariant(v.id, { photo })),
              )}
              <label className="cv-check">
                <input
                  type="checkbox"
                  checked={v.available !== false}
                  onChange={(e) =>
                    changeVariant(v.id, { available: e.target.checked })
                  }
                />{" "}
                Доступен
              </label>
            </div>
          ))}
          <button className="cv-primary cv-wide" onClick={() => go("editor")}>
            Готово
          </button>
        </>
      )}
      {screen === "preview" && draft && (
        <>
          {back("Вид покупателя", "editor")}
          <div className="cv-panel cv-buy">
            <h2>{draft.name || "Новая карточка"}</h2>
            <PurchaseDetails
              product={draft}
              shop
              onAdd={() =>
                notify("Предпросмотр · позиция добавлена в демо-корзину")
              }
            />
          </div>
        </>
      )}
    </div>
  );
}
