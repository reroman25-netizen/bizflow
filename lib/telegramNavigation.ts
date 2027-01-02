const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export type TelegramOrigin = "apps" | "os";
export const telegramSections = ["bot", "campaigns", "notifications"] as const;
export type TelegramSection = (typeof telegramSections)[number];
export function telegramSection(input: unknown) {
  return telegramSections.find(item => item === input);
}

export function telegramWorkspaceHref(app: string, from?: TelegramOrigin, options?: {
  compose?: boolean; product?: string; section?: TelegramSection; bot?: string;
}) {
  return "/business/telegram?" + new URLSearchParams({
    app, ...(from ? { from } : {}), ...(options?.compose ? { compose: "1" } : {}),
    ...(options?.product ? { product: options.product } : {}),
    ...(options?.section ? { section: options.section } : {}), ...(options?.bot ? { bot: options.bot } : {}),
  });
}

export function telegramLaunchTarget(value: string | null) {
  const [, app, origin] = /^manage_([0-9a-f-]{36})_(apps|os|telegram)$/i.exec(value ?? "") ?? [];
  if (!app || !uuid.test(app)) return undefined;
  return telegramWorkspaceHref(app, origin === "apps" || origin === "os" ? origin : undefined);
}
