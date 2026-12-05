"use client";

import React, { useEffect, useState } from "react";
import {
  Download,
  Share,
  MoreVertical,
  PlusSquare,
  ExternalLink,
  X,
  Smartphone,
} from "lucide-react";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

export interface StorePwaInstallProps {
  slug: string;
  businessName: string;
  shortName?: string;
  logoUrl?: string;
  brandColor?: string;
  enabled?: boolean;
  variant?: "banner" | "card";
}

export function StorePwaInstall({
  slug,
  businessName,
  shortName,
  logoUrl,
  brandColor = "#111827",
  enabled = true,
  variant = "banner",
}: StorePwaInstallProps) {
  const [mounted, setMounted] = useState(false);
  const [installed, setInstalled] = useState(false);
  const [deferredPrompt, setDeferredPrompt] =
    useState<BeforeInstallPromptEvent | null>(null);
  const [guideOpen, setGuideOpen] = useState(false);
  const [platform, setPlatform] = useState<"ios" | "telegram" | "android">(
    "android"
  );

  const displayTitle = (shortName || businessName || "Магазин").trim();
  const fullName = (businessName || displayTitle).trim();
  const initials = displayTitle.slice(0, 2).toUpperCase();

  // Привязываем <link rel="manifest">, <link rel="apple-touch-icon">, <title> и <meta name="apple-mobile-web-app-title">
  // строго к текущему магазину ({slug})
  useEffect(() => {
    setMounted(true);
    if (typeof window === "undefined" || !slug) return;

    const cleanSlug = slug.trim();
    const manifestHref = `/api/store-pwa/${encodeURIComponent(cleanSlug)}/manifest`;
    const iconHref = `/api/store-pwa/${encodeURIComponent(cleanSlug)}/icon`;

    document.title = fullName;

    let manifestEl = document.querySelector(
      'link[rel="manifest"]'
    ) as HTMLLinkElement | null;
    if (!manifestEl) {
      manifestEl = document.createElement("link");
      manifestEl.rel = "manifest";
      document.head.appendChild(manifestEl);
    }
    manifestEl.href = manifestHref;

    let appleIconEl = document.querySelector(
      'link[rel="apple-touch-icon"]'
    ) as HTMLLinkElement | null;
    if (!appleIconEl) {
      appleIconEl = document.createElement("link");
      appleIconEl.rel = "apple-touch-icon";
      document.head.appendChild(appleIconEl);
    }
    appleIconEl.href = iconHref;

    let appleTitleEl = document.querySelector(
      'meta[name="apple-mobile-web-app-title"]'
    ) as HTMLMetaElement | null;
    if (!appleTitleEl) {
      appleTitleEl = document.createElement("meta");
      appleTitleEl.name = "apple-mobile-web-app-title";
      document.head.appendChild(appleTitleEl);
    }
    appleTitleEl.content = displayTitle;

    const isStandalone =
      window.matchMedia("(display-mode: standalone)").matches ||
      (window.navigator as unknown as { standalone?: boolean }).standalone ===
        true;
    const installedKey = `tiyin_store_pwa_installed_${cleanSlug}`;
    if (isStandalone || window.localStorage.getItem(installedKey) === "1") {
      setInstalled(true);
    }

    const ua = navigator.userAgent || "";
    const isTg =
      Boolean(
        (
          window as unknown as {
            Telegram?: { WebApp?: { initData?: string } };
          }
        ).Telegram?.WebApp?.initData
      ) || /Telegram/i.test(ua);

    if (isTg) setPlatform("telegram");
    else if (/iPhone|iPad|iPod/i.test(ua)) setPlatform("ios");
    else setPlatform("android");

    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };

    const onAppInstalled = () => {
      try {
        window.localStorage.setItem(installedKey, "1");
      } catch {
        // ignore
      }
      setInstalled(true);
      setDeferredPrompt(null);
      setGuideOpen(false);
    };

    window.addEventListener("beforeinstallprompt", onBeforeInstall);
    window.addEventListener("appinstalled", onAppInstalled);

    return () => {
      window.removeEventListener("beforeinstallprompt", onBeforeInstall);
      window.removeEventListener("appinstalled", onAppInstalled);
    };
  }, [slug, fullName, displayTitle]);

  if (!mounted || enabled === false || installed) {
    return null;
  }

  const handlePressInstall = async () => {
    if (deferredPrompt) {
      try {
        await deferredPrompt.prompt();
        const result = await deferredPrompt.userChoice;
        if (result.outcome === "accepted") {
          try {
            window.localStorage.setItem(`tiyin_store_pwa_installed_${slug}`, "1");
          } catch {
            // ignore
          }
          setInstalled(true);
        }
        setDeferredPrompt(null);
        return;
      } catch {
        // fallback to guide modal
      }
    }
    setGuideOpen(true);
  };

  return (
    <>
      {variant === "banner" ? (
        <div className="px-3.5">
          <button
            type="button"
            onClick={handlePressInstall}
            className="w-full bg-white hover:bg-slate-50 border border-[#E9ECF1] rounded-[18px] px-3.5 py-2.5 flex items-center justify-between gap-3 shadow-tiyin-card tiyin-press text-left"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <div
                className="w-9 h-9 rounded-[11px] text-white font-extrabold text-xs overflow-hidden flex items-center justify-center shrink-0"
                style={{ backgroundColor: brandColor }}
              >
                {logoUrl ? (
                  <img
                    src={logoUrl}
                    alt={fullName}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  initials
                )}
              </div>
              <div className="min-w-0">
                <div className="text-[12.5px] font-bold text-[#08090D] truncate">
                  Установить приложение «{displayTitle}»
                </div>
                <div className="text-[11px] text-[#858B98] truncate">
                  Ярлык витрины на главный экран телефона
                </div>
              </div>
            </div>

            <span
              style={{ backgroundColor: brandColor }}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full text-white text-[11px] font-bold shrink-0"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Установить</span>
            </span>
          </button>
        </div>
      ) : (
        <button
          type="button"
          onClick={handlePressInstall}
          className="w-full py-3 px-4 rounded-2xl bg-neutral-950 hover:bg-neutral-800 text-white text-xs font-bold flex items-center justify-between gap-3 transition"
        >
          <span className="flex items-center gap-2.5 min-w-0">
            <Smartphone className="w-4 h-4 text-emerald-400 shrink-0" />
            <span className="truncate">Установить «{displayTitle}»</span>
          </span>
          <span className="px-2.5 py-1 rounded-lg bg-white/15 text-[11px] shrink-0">
            Инструкция
          </span>
        </button>
      )}

      {guideOpen && (
        <div
          onClick={() => setGuideOpen(false)}
          className="fixed inset-0 bg-black/55 backdrop-blur-[2px] z-[80] flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white w-full max-w-md rounded-t-3xl sm:rounded-3xl p-5 sm:p-6 space-y-4 shadow-2xl"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div
                  className="w-11 h-11 rounded-2xl text-white font-extrabold text-sm overflow-hidden flex items-center justify-center shrink-0 shadow-sm"
                  style={{ backgroundColor: brandColor }}
                >
                  {logoUrl ? (
                    <img
                      src={logoUrl}
                      alt={fullName}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    initials
                  )}
                </div>
                <div className="min-w-0">
                  <h3 className="text-base font-extrabold text-neutral-950 truncate">
                    {fullName}
                  </h3>
                  <p className="text-xs text-slate-500">
                    Как добавить витрину на главный экран
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setGuideOpen(false)}
                className="w-8 h-8 rounded-full bg-slate-100 text-slate-500 flex items-center justify-center shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {platform === "telegram" ? (
              <div className="rounded-2xl bg-slate-50 border border-slate-200/80 p-4 space-y-3 text-xs text-neutral-800">
                <div className="flex items-start gap-2.5">
                  <span className="w-5 h-5 rounded-full bg-neutral-950 text-white text-[11px] font-bold flex items-center justify-center shrink-0">
                    1
                  </span>
                  <span>
                    Нажмите <strong>⋯</strong> в правом верхнем углу и выберите{" "}
                    <strong className="inline-flex items-center gap-1">
                      «Открыть в браузере» <ExternalLink className="w-3 h-3" />
                    </strong>
                  </span>
                </div>
                <div className="flex items-start gap-2.5">
                  <span className="w-5 h-5 rounded-full bg-neutral-950 text-white text-[11px] font-bold flex items-center justify-center shrink-0">
                    2
                  </span>
                  <span>
                    Нажмите <strong>«Поделиться»</strong> (или меню <strong>⋮</strong>) →{" "}
                    <strong>«На экран „Домой“»</strong>.
                  </span>
                </div>
              </div>
            ) : platform === "ios" ? (
              <div className="rounded-2xl bg-slate-50 border border-slate-200/80 p-4 space-y-3 text-xs text-neutral-800">
                <div className="flex items-start gap-2.5">
                  <span className="w-5 h-5 rounded-full bg-neutral-950 text-white text-[11px] font-bold flex items-center justify-center shrink-0">
                    1
                  </span>
                  <span>
                    Нажмите{" "}
                    <strong className="inline-flex items-center gap-1">
                      «Поделиться» <Share className="w-3.5 h-3.5 text-blue-600" />
                    </strong>{" "}
                    на нижней панели Safari.
                  </span>
                </div>
                <div className="flex items-start gap-2.5">
                  <span className="w-5 h-5 rounded-full bg-neutral-950 text-white text-[11px] font-bold flex items-center justify-center shrink-0">
                    2
                  </span>
                  <span>
                    Выберите{" "}
                    <strong className="inline-flex items-center gap-1">
                      «На экран „Домой“» <PlusSquare className="w-3.5 h-3.5 text-neutral-900" />
                    </strong>{" "}
                    и нажмите <strong>«Добавить»</strong>.
                  </span>
                </div>
              </div>
            ) : (
              <div className="rounded-2xl bg-slate-50 border border-slate-200/80 p-4 space-y-3 text-xs text-neutral-800">
                <div className="flex items-start gap-2.5">
                  <span className="w-5 h-5 rounded-full bg-neutral-950 text-white text-[11px] font-bold flex items-center justify-center shrink-0">
                    1
                  </span>
                  <span>
                    Откройте{" "}
                    <strong className="inline-flex items-center gap-1">
                      меню браузера <MoreVertical className="w-3.5 h-3.5" />
                    </strong>{" "}
                    в правом верхнем углу.
                  </span>
                </div>
                <div className="flex items-start gap-2.5">
                  <span className="w-5 h-5 rounded-full bg-neutral-950 text-white text-[11px] font-bold flex items-center justify-center shrink-0">
                    2
                  </span>
                  <span>
                    Нажмите <strong>«Установить приложение»</strong> или{" "}
                    <strong>«Добавить на гл. экран»</strong>.
                  </span>
                </div>
              </div>
            )}

            <button
              type="button"
              onClick={() => setGuideOpen(false)}
              style={{ backgroundColor: brandColor }}
              className="w-full py-3 rounded-2xl text-white text-sm font-bold"
            >
              Понятно
            </button>
          </div>
        </div>
      )}
    </>
  );
}
