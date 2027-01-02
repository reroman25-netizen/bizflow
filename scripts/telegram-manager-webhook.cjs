// Run inside the TIYIN Next.js container. Dry run unless --apply is present.
"use strict";

const https = require("node:https");
const { isIP } = require("node:net");
const normalize = value => value?.trim() || "";
const env = process.env;
const notify = normalize(env.TELEGRAM_NOTIFY_BOT_TOKEN || env.TELEGRAM_BOT_TOKEN);
const auth = normalize(env.TELEGRAM_AUTH_BOT_TOKEN);
const dedicated = normalize(env.TELEGRAM_MANAGED_MANAGER_TOKEN);
const managerUsername = normalize(env.TELEGRAM_MANAGED_MANAGER_USERNAME).toLowerCase() || "tiyinapp";
const allowedPaths = new Map([
  ["/api/telegram/webhook", [notify, env.TELEGRAM_WEBHOOK_SECRET]],
  ["/api/auth/telegram-bot", [auth, env.TIYIN_ID_WEBHOOK_SECRET]],
  ["/api/telegram/managed/manager", [null, env.TELEGRAM_MANAGED_MANAGER_WEBHOOK_SECRET]],
]);
const apply = process.argv.includes("--apply");
const fixedIp = process.argv.find(arg => arg.startsWith("--fixed-ip="))?.slice(11);
const restore = process.argv.find(arg => arg.startsWith("--restore="))?.slice(10);

function telegram(token, method, params = {}) {
  if (!/^\d+:[A-Za-z0-9_-]+$/.test(token)) throw new Error("Некорректный формат токена.");
  const body = JSON.stringify(params);
  return new Promise((resolve, reject) => {
    const fail = status => reject(new Error(method + " завершился ошибкой (" + status + ")."));
    const req = https.request({
      hostname: "api.telegram.org", path: "/bot" + token + "/" + method, method: "POST",
      signal: AbortSignal.timeout(10_000),
      headers: { "content-type": "application/json", "content-length": Buffer.byteLength(body) },
    }, async res => {
      try {
        const chunks = [];
        let length = 0;
        for await (const chunk of res) {
          length += chunk.length;
          if (length > 64 * 1024) throw new Error();
          chunks.push(chunk);
        }
        const result = JSON.parse(Buffer.concat(chunks).toString("utf8"));
        if (res.statusCode !== 200 || !result.ok) return fail(res.statusCode);
        resolve(result.result);
      } catch {
        fail(res.statusCode || "ответ Telegram");
      }
    });
    req.on("error", () => fail("сеть"));
    req.end(body);
  });
}

async function main() {
  const args = process.argv.slice(2);
  if (args.some(arg => arg !== "--apply" && !arg.startsWith("--fixed-ip=") && !arg.startsWith("--restore=")) ||
      (fixedIp !== undefined && !isIP(fixedIp))) throw new Error("Проверьте параметры команды.");

  let token;
  for (const candidate of new Set(dedicated ? [dedicated] : [notify, auth])) {
    if (!candidate) continue;
    const me = await telegram(candidate, "getMe").catch(() => null);
    if (me?.username?.toLowerCase() === managerUsername && me.can_manage_bots === true) {
      token = candidate;
      break;
    }
  }
  if (!token) throw new Error("Серверный токен управляющего бота с правом управления не найден.");

  const info = await telegram(token, "getWebhookInfo");
  if (!info.url) throw new Error("У @tiyinapp нет активного webhook. Команда обновляет только действующий webhook.");
  const url = new URL(info.url);
  const origin = new URL(env.NEXT_PUBLIC_SITE_URL || "");
  const route = allowedPaths.get(url.pathname);
  if (url.protocol !== "https:" || url.origin !== origin.origin || url.username || url.password ||
      url.hash || url.search || !route || (route[0] !== null && route[0] !== token)) {
    throw new Error("Маршрут или токен действующего webhook отличается от настроек TIYIN. Изменения остановлены.");
  }

  const previous = info.allowed_updates ?? [];
  const restored = restore?.split(",").filter(Boolean);
  if (restored?.some(update => !/^[a-z_]+$/.test(update))) throw new Error("Некорректный список событий.");
  const desired = restored ?? (previous.length ? [...new Set([...previous, "managed_bot", "message"])] : []);
  const changed = JSON.stringify(previous) !== JSON.stringify(desired);
  console.log(JSON.stringify({
    route: url.pathname,
    allowedBefore: previous.length ? previous : "Telegram default",
    allowedAfter: desired.length ? desired : "Telegram default",
    pendingUpdates: info.pending_update_count,
    customCertificate: info.has_custom_certificate,
    willApply: apply && changed,
  }, null, 2));
  if (!apply || !changed) return;

  if (info.has_custom_certificate) throw new Error("Обновите webhook по прежнему способу с тем же TLS-сертификатом.");
  if (fixedIp && info.ip_address && fixedIp !== info.ip_address) {
    throw new Error("Указанный IP отличается от текущего IP webhook.");
  }
  const secret = normalize(route[1]);
  if (!/^[A-Za-z0-9_-]{1,256}$/.test(secret)) throw new Error("Секрет действующего webhook в окружении отсутствует.");
  await telegram(token, "setWebhook", {
    url: info.url, secret_token: secret, allowed_updates: desired, drop_pending_updates: false,
    ...(info.max_connections ? { max_connections: info.max_connections } : {}),
    ...(fixedIp ? { ip_address: fixedIp } : {}),
  });
  const verified = await telegram(token, "getWebhookInfo");
  if (verified.url !== info.url ||
      [...(verified.allowed_updates ?? [])].sort().join(",") !== [...desired].sort().join(",")) {
    throw new Error("Telegram вернул другой URL или список событий. Проверьте webhook.");
  }
  console.log("Настройка подтверждена Telegram.");
}

main().catch(error => {
  console.error(error instanceof TypeError ? "Некорректный адрес в конфигурации." : error.message);
  process.exitCode = 1;
});
