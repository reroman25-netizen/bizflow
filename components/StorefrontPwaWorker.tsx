"use client";

import { createContext, useContext, useEffect, useState } from "react";

interface InstallPrompt extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

const InstallPromptContext = createContext<InstallPrompt | null>(null);

export function useStorefrontInstallPrompt() {
  return useContext(InstallPromptContext);
}

export function StorefrontPwaWorker({ scope, children }: { scope: string; children: React.ReactNode }) {
  const [prompt, setPrompt] = useState<InstallPrompt | null>(null);

  useEffect(() => {
    const capture = (event: Event) => {
      event.preventDefault();
      setPrompt(event as InstallPrompt);
    };
    const installed = () => setPrompt(null);
    window.addEventListener("beforeinstallprompt", capture);
    window.addEventListener("appinstalled", installed);
    if ("serviceWorker" in navigator) {
      void navigator.serviceWorker.register("/storefront-sw.js", { scope }).catch(() => {});
    }
    return () => {
      window.removeEventListener("beforeinstallprompt", capture);
      window.removeEventListener("appinstalled", installed);
    };
  }, [scope]);

  return <InstallPromptContext.Provider value={prompt}>{children}</InstallPromptContext.Provider>;
}
