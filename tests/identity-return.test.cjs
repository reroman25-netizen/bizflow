const { test } = require("node:test");
const assert = require("node:assert/strict");
const ts = require("typescript");
const fs = require("fs");
const compile = (file, requireModule) => {
  const out = {};
  new Function("exports", "require", ts.transpileModule(fs.readFileSync(file, "utf8"), {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  }).outputText)(out, requireModule);
  return out;
};
const routes = compile("lib/tiyinOsRoutes.ts");
const out = compile("lib/identityDestination.ts", (id) => {
  if (id === "./tiyinOsRoutes") return routes;
  if (id === "./telegramNavigation") return compile("lib/telegramNavigation.ts");
  assert.equal(id, "./tiyinAppsNavigation");
  return compile("lib/tiyinAppsNavigation.ts");
});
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
  for (const path of ["/business", "/business/launch", "/business/os", "/business?service=apps", "/business?service=catalog", "/business?service=pay", "/business?service=delivery", "/business?service=notifications", "/business?service=profile", "/business?service=workspace", "/business?service=support"]) {
    assert.equal(out.safeTarget(path), path);
    for (const host of ["tiyin.kz", "app.tiyin.kz"])
      assert.equal(out.destination(host, new URLSearchParams({ returnTo: path, from: "consumer" })), path);
  }
  assert.equal(out.destination("tiyin.kz", new URLSearchParams({ from: "consumer" })), "/");
  assert.equal(out.safeTarget("/business?returnTo=//other.test"), null);
  assert.equal(out.safeTarget("/business?service=bad"), null);
  assert.equal(out.safeTarget("/business?service=apps&next=//other.test"), null);
});

test("An app deep link retains the selected app and view through login", () => {
  const id = "aaaaaaaa-0000-4000-8000-000000000001";
  const link = "/business?service=apps&app=" + id + "&view=orders";
  assert.equal(out.destination("app.tiyin.kz", new URLSearchParams({ returnTo: link })), link);
  assert.equal(out.safeTarget(link + "&app=" + id), null);
  assert.equal(out.safeTarget(link + "&next=https://example.invalid"), null);
  assert.equal(out.safeTarget("/business?service=apps&app=%2F%2Fexample.invalid"), null);
});

test("A Telegram publication link returns to the personal workspace after login", () => {
  const link = "/business/telegram?app=aaaaaaaa-0000-4000-8000-000000000001&from=os&compose=1";
  assert.equal(out.safeTarget(link), link);
});


test("Telegram bot sections preserve context without accepting an external return path", () => {
  const id = "aaaaaaaa-0000-4000-8000-000000000001";
  const href = "/business/telegram?app=" + id + "&from=apps&section=bot&bot=101";
  assert.equal(out.safeTarget(href), href);
  assert.equal(out.safeTarget(href.replace("section=bot", "section=https://example.invalid")), null);
  const { telegramLaunchTarget } = compile("lib/telegramNavigation.ts");
  assert.equal(telegramLaunchTarget("manage_" + id + "_apps"), "/business/telegram?app=" + id + "&from=apps");
  assert.equal(telegramLaunchTarget("manage_" + id + "_other"), undefined);
});
