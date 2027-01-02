export const appViews = ["home", "analytics", "orders", "design", "buyer", "manage"] as const;
export type AppView = (typeof appViews)[number];
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export function appDestination(app: unknown, view: unknown) {
  if (typeof app !== "string" || !uuid.test(app)) return undefined;
  return { app, view: appViews.find(item => item === view) ?? "home" } as const;
}

export function appWorkspaceHref(app?: string, view: AppView = "home") {
  if (!app) return "/business?service=apps";
  const query = new URLSearchParams({ service: "apps", app });
  if (view !== "home") query.set("view", view);
  return "/business?" + query;
}
