"use client";

import Link from "next/link";
import { tiyinOsHome } from "@/lib/tiyinOsRoutes";
import { ArrowLeft, Download } from "lucide-react";
import { useEffect, useState } from "react";
import { BottomSheet, Button } from "./ui";

type InstallPrompt = Event & { prompt: () => Promise<void> };

export function BusinessAppActions({ ecosystemHref = tiyinOsHome, showHomeLink = true }: { ecosystemHref?: string; showHomeLink?: boolean }) {
  const [prompt, setPrompt] = useState<InstallPrompt>();
  const [installed, setInstalled] = useState(false);
  const [help, setHelp] = useState(false);

  useEffect(() => {
    const capture = (event: Event) => {
      event.preventDefault();
      setPrompt(event as InstallPrompt);
    };
    const complete = () => {
      setInstalled(true);
      setPrompt(undefined);
    };
    const standalone = window.matchMedia("(display-mode: standalone)").matches ||
      (navigator as Navigator & { standalone?: boolean }).standalone;
    if (standalone) complete();
    window.addEventListener("beforeinstallprompt", capture);
    window.addEventListener("appinstalled", complete);
    return () => {
      window.removeEventListener("beforeinstallprompt", capture);
      window.removeEventListener("appinstalled", complete);
    };
  }, []);

  async function install() {
    if (!prompt) {
      setHelp(true);
      return;
    }
    setPrompt(undefined);
    try {
      await prompt.prompt();
    } catch {
      setHelp(true);
    }
  }

  return (
    <div data-ui-theme="light" className="tb-row flex-wrap justify-between gap-2 px-3 py-2">
      {showHomeLink && <Link href={ecosystemHref} className="inline-flex min-h-11 items-center gap-2 text-sm">
        <ArrowLeft size={18} aria-hidden /> Главная TIYIN OS
      </Link>}
      {!installed && (
        <Button variant="secondary" leftIcon={<Download size={18} />} onClick={install}>
          Установить приложение
        </Button>
      )}
      {help && (
        <BottomSheet open title="Установить приложение" mode="half" onClose={() => setHelp(false)}>
          <div className="space-y-3">
            <p>На iPhone откройте эту страницу в Safari. Нажмите «Поделиться», затем «На экран Домой».</p>
            <p>На Android или компьютере откройте меню браузера и выберите «Установить приложение» или «Добавить на главный экран».</p>
          </div>
        </BottomSheet>
      )}
    </div>
  );
}
