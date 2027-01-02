export const tiyinOsHome = "/business/os";

const destinations = ["apps", "telegram", "catalog", "pay", "delivery", "notifications", "workspace", "profile", "support"] as const;
export type BusinessDestination = (typeof destinations)[number];

const cabinetTabs = ["home", "os", "finance", "alerts", "orders", "connect", "ai", "catalog", "settings", "services", "products"] as const;

export function businessTab(value: string | string[] | null | undefined) {
  return cabinetTabs.find((tab) => tab === value);
}

export function businessDestination(value: string | string[] | undefined) {
  return destinations.find((entry) => entry === value);
}

export function businessHref(destination?: BusinessDestination) {
  if (destination === "telegram") return "/business/telegram";
  return destination ? "/business?service=" + destination : "/business";
}
