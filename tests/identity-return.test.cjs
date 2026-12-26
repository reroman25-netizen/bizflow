const { test } = require("node:test");
const assert = require("node:assert/strict");
const ts = require("typescript");
const fs = require("fs");
const out = {};
new Function(
  "exports",
  ts.transpileModule(fs.readFileSync("lib/identityDestination.ts", "utf8"), {
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.CommonJS,
    },
  }).outputText,
)(out);
test("Only registered local destinations and single storefront order paths survive", () => {
  for (const address of [
    "//example.invalid",
    "https://example.invalid",
    "/a/../dashboard",
    "/shop?tiyin=orders&next=other",
    "/a%2fb?tiyin=orders",
    "/\\example.invalid",
    "/api/auth",
  ])
    assert.equal(out.safeTarget(address), null);
  for (const shop of ["shop-a", "shop-b"])
    assert.equal(
      out.destination(
        "tiyin.kz",
        new URLSearchParams({ returnTo: "/" + shop + "?tiyin=orders" }),
      ),
      "/" + shop + "?tiyin=orders",
    );
  assert.equal(
    out.destination("app.tiyin.kz", new URLSearchParams({ mode: "business" })),
    "/consumer/home",
  );
  assert.equal(
    out.destination(
      "tiyin.kz",
      new URLSearchParams({ returnTo: "/dashboard" }),
    ),
    "/dashboard",
  );
  assert.equal(
    out.destination("id.tiyin.kz", new URLSearchParams()),
    "/auth/security",
  );
});


test("Unified business entries survive both login contexts", () => {
  for (const path of ["/business", "/business/launch"]) {
    assert.equal(out.safeTarget(path), path);
    for (const host of ["tiyin.kz", "app.tiyin.kz"])
      assert.equal(out.destination(host, new URLSearchParams({ returnTo: path, from: "consumer" })), path);
  }
  assert.equal(out.destination("tiyin.kz", new URLSearchParams({ from: "consumer" })), "/");
  assert.equal(out.safeTarget("/business?returnTo=//other.test"), null);
});
