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
  if (shop === "/business" || shop === "/business/launch" || shop === tiyinOsHome || shop?.startsWith("/business?service=")) return shop;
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
