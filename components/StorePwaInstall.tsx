"use client";
import { Sheet } from "./ui/Sheet";

import React, { useEffect, useState } from "react";
import {
  Download,
  Share,
  MoreVertical,
  PlusSquare,
  ExternalLink,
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

  useEffect(() => {
    setMounted(true);
    if (!slug) return;

    const cleanSlug = slug.trim();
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
  }, [slug]);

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
                <div className="text-[12.5px] font-bold text-tiyin-ink truncate">
                  Установить приложение «{displayTitle}»
                </div>
                <div className="text-[11px] text-tiyin-muted truncate">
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
          className="w-full py-3 px-4 rounded-2xl ui-primary  text-xs font-bold flex items-center justify-between gap-3 transition"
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
        <Sheet title="Установка приложения" close={() => setGuideOpen(false)}>
          <div className="overflow-y-auto px-5 pb-5 space-y-4">
            <div className="pr-11">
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
        </Sheet>
      )}
    </>
  );
}
