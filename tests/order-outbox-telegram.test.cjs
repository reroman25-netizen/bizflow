const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");
const { test } = require("node:test");
const ts = require("typescript");

const root = path.resolve(__dirname, "..");
const resolve = Module._resolveFilename;
Module._resolveFilename = function (name, ...args) {
  return resolve.call(this, name.startsWith("@/") ? path.join(root, name.slice(2)) : name, ...args);
};
require.extensions[".ts"] = (module, filename) => {
  module._compile(ts.transpileModule(fs.readFileSync(filename, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, esModuleInterop: true, target: ts.ScriptTarget.ES2022 },
  }).outputText, filename);
};

const { sendOutboxTelegram } = require("../lib/orderOutbox.ts");
const payload = { token: "synthetic-token", recipient: "synthetic-recipient", text: "Synthetic message" };

test("Telegram outcomes distinguish confirmation, definitive failure, backoff and uncertainty", async (context) => {
  const fetch = context.mock.method(globalThis, "fetch", async () => {});
  const cases = [
    [() => Response.json({ ok: true, result: { message_id: 1 } }), { outcome: "ok" }],
    [() => Response.json({ ok: false, error_code: 403 }, { status: 403 }), { outcome: "reject" }],
    [() => Response.json({ ok: false, error_code: 429, parameters: { retry_after: 90 } }, { status: 429 }), { outcome: "retry", delay: 90 }],
    [() => Response.json({ ok: false, error_code: 500 }, { status: 500 }), { outcome: "uncertain" }],
    [() => new Response("proxy HTML", { status: 429 }), { outcome: "uncertain" }],
    [() => Response.json({ ok: true }), { outcome: "uncertain" }],
    [() => { throw new Error("connection closed after send"); }, { outcome: "uncertain" }],
  ];
  for (const [response, expected] of cases) {
    fetch.mock.mockImplementationOnce(async (url, options) => {
      assert.equal(String(url), "https://api.telegram.org/botsynthetic-token/sendMessage");
      assert.equal(options.redirect, "error");
      assert.ok(options.signal);
      return response();
    });
    assert.deepEqual(await sendOutboxTelegram(payload), expected);
  }
  assert.equal(fetch.mock.callCount(), cases.length);
});
