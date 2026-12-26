const assert = require("node:assert/strict");
const { test } = require("node:test");
const { readFileSync } = require("node:fs");
const ts = require("typescript");

const manifestModule = {};
const manifestSource = readFileSync("app/consumer/manifest.webmanifest/route.ts", "utf8");
const { outputText } = ts.transpileModule(manifestSource, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
});
new Function("exports", outputText)(manifestModule);
const { GET } = manifestModule;

async function manifest(host) {
  const response = GET(new Request("https://" + host + "/consumer/manifest.webmanifest", {
    headers: { host },
  }));
  return response.json();
}

test("TIYIN PWA keeps the business and company routes in scope on its public hosts", async () => {
  for (const host of ["tiyin.kz", "app.tiyin.kz"]) {
    const { id, start_url, scope, display } = await manifest(host);
    assert.equal(id, "/consumer/home");
    assert.equal(start_url, "/consumer/home");
    assert.equal(display, "standalone");
    assert.equal(scope, "/");
    for (const path of ["/", "/consumer/home", "/business", "/company/atelier"]) {
      assert.ok(path.startsWith(scope));
    }
  }
});

test("other hosts keep the existing narrowly scoped consumer install", async () => {
  for (const host of ["localhost:3000", "tiyin.kz.example.test"]) {
    assert.equal((await manifest(host)).scope, "/consumer/");
  }
});
