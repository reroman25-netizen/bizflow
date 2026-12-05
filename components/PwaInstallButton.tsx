"use client";

import React, { useEffect, useState } from "react";
import { Download, Share, MoreVertical, PlusSquare, ExternalLink, X, Smartphone } from "lucide-react";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

export interface PwaInstallButtonProps {
  businessName: string;
  logoUrl?: string;
  pwaEnabled?: boolean;
  brandColor?: string;
  variant?: "banner" | "card";
}

export function PwaInstallButton({
  businessName,
  logoUrl,
  pwaEnabled = true,
  brandColor = "#111827",
  variant = "card",
}: PwaInstallButtonProps) {
  const [mounted, setMounted] = useState(false);
  const [isInstalled, setIsInstalled] = useState(false);
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [guideOpen, setGuideOpen] = useState(false);
  const [platform, setPlatform] = useState<"ios" | "telegram" | "android">("android");

  useEffect(() => {
    setMounted(true);
    if (typeof window === "undefined") return;

    const checkStandalone = () => {
      const standaloneMatch = window.matchMedia("(display-mode: standalone)").matches;
      const iosStandalone =
        (window.navigator as unknown as { standalone?: boolean }).standalone === true;
      const savedFlag = window.localStorage.getItem("tiyin_pwa_installed") === "1";
      if (standaloneMatch || iosStandalone || savedFlag) {
        setIsInstalled(true);
      }
    };

    checkStandalone();
    try {
      const standaloneNow =
        window.matchMedia("(display-mode: standalone)").matches ||
        (window.navigator as unknown as { standalone?: boolean }).standalone === true;
      if (standaloneNow) {
        const pwaSlug =
          window.localStorage.getItem("tiyin_pwa_store_slug") ||
          window.localStorage.getItem("tiyin_last_storefront_slug");
        const curPath = window.location.pathname || "/";
        if (pwaSlug && (curPath === "/" || curPath.startsWith("/auth") || curPath.startsWith("/dashboard"))) {
          window.location.replace(`/${encodeURIComponent(pwaSlug)}`);
        }
      }
    } catch {
      // ignore
    }

    const ua = navigator.userAgent || "";
    const isTgWebView =
      Boolean((window as unknown as { Telegram?: { WebApp?: { initData?: string } } }).Telegram?.WebApp?.initData) ||
      /Telegram/i.test(ua);

    if (isTgWebView) {
      setPlatform("telegram");
    } else if (/iPhone|iPad|iPod/i.test(ua)) {
      setPlatform("ios");
    } else {
      setPlatform("android");
    }

    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };

    const onAppInstalled = () => {
      window.localStorage.setItem("tiyin_pwa_installed", "1");
      setIsInstalled(true);
      setDeferredPrompt(null);
      setGuideOpen(false);
    };

    window.addEventListener("beforeinstallprompt", onBeforeInstall);
    window.addEventListener("appinstalled", onAppInstalled);

    return () => {
      window.removeEventListener("beforeinstallprompt", onBeforeInstall);
      window.removeEventListener("appinstalled", onAppInstalled);
    };
  }, []);

  if (!mounted || pwaEnabled === false || isInstalled) {
    return null;
  }

  const cleanName = (businessName || "Магазин").trim();
  const initials = cleanName.slice(0, 2).toUpperCase();

  const handleInstallClick = async () => {
    if (deferredPrompt) {
      try {
        await deferredPrompt.prompt();
        const choice = await deferredPrompt.userChoice;
        if (choice.outcome === "accepted") {
          window.localStorage.setItem("tiyin_pwa_installed", "1");
          setIsInstalled(true);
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
            onClick={handleInstallClick}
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
                    alt={cleanName}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  initials
                )}
              </div>
              <div className="min-w-0">
                <div className="text-[12.5px] font-bold text-[#08090D] truncate">
                  Установить приложение «{cleanName}»
                </div>
                <div className="text-[11px] text-[#858B98] truncate">
                  Быстрый доступ на главный экран без браузера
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
          onClick={handleInstallClick}
          className="w-full py-3 px-4 rounded-2xl bg-neutral-950 hover:bg-neutral-800 text-white text-xs font-bold flex items-center justify-between gap-3 transition"
        >
          <span className="flex items-center gap-2.5 min-w-0">
            <Smartphone className="w-4 h-4 text-emerald-400 shrink-0" />
            <span className="truncate">Установить приложение «{cleanName}»</span>
          </span>
          <span className="px-2.5 py-1 rounded-lg bg-white/15 text-[11px] shrink-0">
            Инструкция
          </span>
        </button>
      )}

      {/* SHORT INSTALL GUIDE MODAL */}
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
                      alt={cleanName}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    initials
                  )}
                </div>
                <div className="min-w-0">
                  <h3 className="text-base font-extrabold text-neutral-950 truncate">
                    Установить «{cleanName}»
                  </h3>
                  <p className="text-xs text-slate-500">
                    Иконка магазина появится на главном экране телефона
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
                <div className="font-bold text-neutral-950">
                  Вы открыли витрину внутри Telegram:
                </div>
                <div className="flex items-start gap-2.5">
                  <span className="w-5 h-5 rounded-full bg-neutral-950 text-white text-[11px] font-bold flex items-center justify-center shrink-0">
                    1
                  </span>
                  <span>
                    Нажмите <strong>⋯</strong> в правом верхнем углу и выберите{" "}
                    <strong className="inline-flex items-center gap-1">
                      «Открыть в Safari / Браузере» <ExternalLink className="w-3 h-3" />
                    </strong>
                  </span>
                </div>
                <div className="flex items-start gap-2.5">
                  <span className="w-5 h-5 rounded-full bg-neutral-950 text-white text-[11px] font-bold flex items-center justify-center shrink-0">
                    2
                  </span>
                  <span>
                    В браузере нажмите <strong>«Поделиться»</strong> (или меню <strong>⋮</strong>) и выберите{" "}
                    <strong>«На экран «Домой»»</strong>.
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
                    Нажмите кнопку{" "}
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
                    Пролистайте вниз и нажмите{" "}
                    <strong className="inline-flex items-center gap-1">
                      «На экран «Домой»» <PlusSquare className="w-3.5 h-3.5 text-neutral-900" />
                    </strong>
                    , затем <strong>«Добавить»</strong>.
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
                    Нажмите{" "}
                    <strong className="inline-flex items-center gap-1">
                      меню браузера <MoreVertical className="w-3.5 h-3.5" />
                    </strong>{" "}
                    в правом верхнем углу экрана.
                  </span>
                </div>
                <div className="flex items-start gap-2.5">
                  <span className="w-5 h-5 rounded-full bg-neutral-950 text-white text-[11px] font-bold flex items-center justify-center shrink-0">
                    2
                  </span>
                  <span>
                    Выберите <strong>«Установить приложение»</strong> или{" "}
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
