import { telegramLaunchTarget } from "./telegramNavigation";

type WebApp = { initData?: string; openTelegramLink?: (url: string) => void };
let launchProof = "";
const continued = new Set<string>();

export function telegramWebApp() {
  return (window as Window & { Telegram?: { WebApp?: WebApp } }).Telegram?.WebApp;
}

export function telegramLaunchData() {
  const hash = new URLSearchParams(location.hash.slice(1));
  const query = new URLSearchParams(location.search);
  // The router can remove the launch fragment. Retain it for this document
  // only. The server still validates every byte, session and expiry.
  const candidates = [telegramWebApp()?.initData, hash.get("tgWebAppData"), query.get("tgWebAppData")];
  const date = (value: string) => Number(new URLSearchParams(value).get("auth_date")) || 0;
  for (const value of candidates) {
    if (value && value.length <= 8192 && (!launchProof || date(value) > date(launchProof))) launchProof = value;
  }
  return launchProof;
}

export function telegramContinuation() {
  const target = telegramLaunchTarget(new URLSearchParams(telegramLaunchData()).get("start_param") ||
    new URLSearchParams(location.search).get("tgWebAppStartParam"));
  if (!target || continued.has(target)) return undefined;
  continued.add(target);
  return target;
}

export function openTelegram(url: string) {
  const bridge = telegramWebApp();
  if (bridge?.openTelegramLink) bridge.openTelegramLink(url);
  else window.location.assign(url);
}
