const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");
const { readFileSync } = require("node:fs");
const { Readable } = require("node:stream");
const { test } = require("node:test");
const vm = require("node:vm");

const script = readFileSync("scripts/telegram-manager-webhook.cjs", "utf8");
const token = "200:test-manager-token";
const secret = "existing-webhook-secret";
const path = "/api/telegram/webhook";
const url = "https://tiyin.kz" + path;

async function run(args, webhook = {}, username = "tiyinapp") {
  const output = [];
  const errors = [];
  const requests = [];
  const info = { url, pending_update_count: 5, max_connections: 22, allowed_updates: ["callback_query"], ...webhook };
  const fakeProcess = {
    argv: ["node", "script", ...args],
    env: { TELEGRAM_NOTIFY_BOT_TOKEN: token, TELEGRAM_WEBHOOK_SECRET: secret, NEXT_PUBLIC_SITE_URL: "https://tiyin.kz" },
  };
  await vm.runInNewContext(script, {
    process: fakeProcess,
    console: { log: x => output.push(x), error: x => errors.push(x) },
    Buffer, AbortSignal, URL,
    require(name) {
      if (name !== "node:https") return require(name);
      return { request(options, onResponse) {
        assert.equal(options.hostname, "api.telegram.org");
        const [, actualToken, method] = /^\/bot([^/]+)\/(.+)$/.exec(options.path);
        assert.equal(actualToken, token);
        const request = new EventEmitter();
        request.end = body => {
          const params = JSON.parse(body);
          requests.push([method, params]);
          if (method === "setWebhook") info.allowed_updates = [...params.allowed_updates].reverse();
          const result = method === "getMe" ? { username, can_manage_bots: true }
            : method === "getWebhookInfo" ? info : true;
          const response = Readable.from([Buffer.from(JSON.stringify({ ok: true, result }))]);
          response.statusCode = 200;
          void onResponse(response);
        };
        return request;
      } };
    },
  });
  assert.ok(!output.concat(errors).join("\n").includes(token));
  assert.ok(!output.concat(errors).join("\n").includes(secret));
  return { requests, exitCode: fakeProcess.exitCode };
}

test("webhook dry run performs no writes and apply keeps existing callback delivery", async () => {
  const dryRun = await run([]);
  assert.deepEqual(dryRun.requests.map(([method]) => method), ["getMe", "getWebhookInfo"]);
  const update = await run(["--apply"]);
  assert.deepEqual(update.requests.map(([method]) => method), ["getMe", "getWebhookInfo", "setWebhook", "getWebhookInfo"]);
  assert.deepEqual(update.requests[2][1], {
    url, secret_token: secret, allowed_updates: ["callback_query", "managed_bot", "message"],
    drop_pending_updates: false, max_connections: 22,
  });
});

test("webhook refuses a foreign manager, route or custom certificate and keeps Telegram default", async () => {
  for (const [info, username] of [
    [{}, "someone_else"],
    [{ url: "https://foreign.example/hook" }, "tiyinapp"],
    [{ has_custom_certificate: true }, "tiyinapp"],
  ]) {
    const result = await run(["--apply"], info, username);
    assert.equal(result.exitCode, 1);
    assert.ok(!result.requests.some(([method]) => method === "setWebhook"));
  }
  const defaults = await run(["--apply"], { allowed_updates: undefined });
  assert.ok(!defaults.requests.some(([method]) => method === "setWebhook"));
});
