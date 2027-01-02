import { telegramSection } from "./telegramNavigation";
import { appDestination, appWorkspaceHref } from "./tiyinAppsNavigation";
import { businessDestination, businessHref, tiyinOsHome } from "./tiyinOsRoutes";

// Navigation intent only. Business access is always checked against the Auth UUID.
export function isConsumerLogin(hostname: string, from: string | null) {
  return hostname === "app.tiyin.kz" || from === "consumer";
}

const services = [
  "/",
  "/dashboard",
  "/business",
  "/business/launch",
  tiyinOsHome,
  "/consumer/home",
  "/delivery",
  "/admin",
  "/auth/security",
  "/design-system/blocks-studio/catalog-live",
  "/auth/consent",
];
export function safeTarget(value: string | null) {
  if (value && services.includes(value)) return value;
  if (value === "/business/telegram") return value;
  if (value?.startsWith("/business/telegram?") && value.length < 180) {
    const query = new URLSearchParams(value.slice("/business/telegram?".length));
    const keys = [...query.keys()];
    const id = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
    if (new Set(keys).size === keys.length && keys.every(key =>
      key === "compose" ? query.get(key) === "1" : key === "section" ? Boolean(telegramSection(query.get(key))) : key === "bot" ? /^[1-9]\d{0,15}$/.test(query.get(key) ?? "") : key === "from" ? ["apps", "os"].includes(query.get(key) ?? "") :
        (key === "app" || key === "product") && id.test(query.get(key) || "")
    )) return "/business/telegram?" + query.toString();
  }
  if (value?.startsWith("/business?service=apps&") && value.length < 160) {
    const params = new URLSearchParams(value.slice("/business?".length));
    const keys = [...params.keys()];
    const app = appDestination(params.get("app"), params.get("view"));
    if (app && new Set(keys).size === keys.length && keys.every(key => ["service", "app", "view"].includes(key))) {
      return appWorkspaceHref(app.app, app.view);
    }
  }
  const entry = /^\/business\?service=([a-z]+)$/.exec(value ?? "")?.[1];
  const service = businessDestination(entry);
  if (service) return businessHref(service);
  if (value && /^\/[a-z0-9][a-z0-9_-]{0,79}\?tiyin=orders$/i.test(value))
    return value;
  return null;
}
export function destination(host: string, params: URLSearchParams) {
  const shop = safeTarget(params.get("returnTo"));
  if (shop === "/auth/consent")
    return host === "id.tiyin.kz" ? shop : "/";
  if (shop === "/auth/security") return shop;
  if (shop?.endsWith("?tiyin=orders")) return shop;
  if (shop === "/business" || shop === "/business/launch" || shop === tiyinOsHome || shop?.startsWith("/business?service=") || shop === "/business/telegram" || shop?.startsWith("/business/telegram?")) return shop;
  if (isConsumerLogin(host, params.get("from"))) {
    return host === "app.tiyin.kz" ? "/consumer/home" : "/";
  }
  return (
    shop ||
    (params.get("mode") === "client"
      ? "/"
      : host === "id.tiyin.kz"
        ? "/auth/security"
        : "/dashboard")
  );
}
