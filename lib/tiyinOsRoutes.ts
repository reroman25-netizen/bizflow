export const tiyinOsHome = "/business/os";

const destinations = ["apps", "catalog", "pay", "delivery", "notifications", "profile", "support"] as const;
export type BusinessDestination = (typeof destinations)[number];

export function businessDestination(value: string | string[] | undefined) {
  return destinations.find((entry) => entry === value);
}

export function businessHref(destination?: BusinessDestination) {
  return destination ? "/business?service=" + destination : "/business";
}
