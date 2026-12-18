// Isolated Next production build with https://auth.test.invalid, OTP=1, SSO=0.
const { chromium } = require("playwright-core");
const assert = require("node:assert/strict");
(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.TIYIN_CHROMIUM || "/usr/bin/chromium",
    args: ["--no-sandbox"],
  });
  try {
    const web = "https://tiyin.kz";
    const user = {
      id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      email: "owner@example.test",
      email_confirmed_at: "2026-01-01",
      role: "authenticated",
      app_metadata: { provider: "email" },
      user_metadata: {},
    };
    const page = await browser.newPage({
      viewport: { width: 390, height: 844 },
      serviceWorkers: "block",
    });
    page.setDefaultTimeout(8000);
    await page.addInitScript(() => {
      window.Telegram = {
        WebApp: { initData: "fixture", ready() {}, expand() {} },
      };
    });
    let telegram = 0,
      verified = 0;
    await page.route("**/*", async (route) => {
      const req = route.request(),
        url = new URL(req.url()),
        path = url.pathname;
      if (/telegram-widget|api\/auth\/telegram/.test(req.url())) telegram++;
      const json = (body) =>
        route.fulfill({
          json: body,
          headers: { "access-control-allow-origin": "*" },
        });
      if (url.origin === "https://auth.test.invalid") {
        if (path === "/auth/v1/otp") return json({});
        if (path === "/auth/v1/verify") {
          assert.equal(req.postDataJSON().type, "email");
          verified++;
          return json({
            user,
            access_token: "fixture",
            refresh_token: "fixture",
            expires_in: 3600,
            token_type: "bearer",
          });
        }
        if (path === "/auth/v1/user") return json(user);
        if (path === "/rest/v1/profiles")
          return json([{ id: user.id, role: "business" }]);
        return json([]);
      }
      if (url.origin !== web) return route.abort();
      if (path.startsWith("/api/")) return json({ isAdmin: false });
      const response = await route.fetch({
        url: "http://127.0.0.1:3254" + path + url.search,
        maxRedirects: 0,
      });
      return route.fulfill({ response });
    });
    await page.goto(web + "/auth?returnTo=/dashboard");
    await page.getByText("Продолжить по электронной почте").waitFor();
    assert.equal(
      await page.getByRole("button", { name: /Telegram|код у бота/ }).count(),
      0,
    );
    await page.getByText("Продолжить по электронной почте").click();
    await page.fill("[type=email]", user.email);
    await page.locator("input[type=checkbox]").check();
    await page
      .getByRole("button", { name: "Получить код", exact: true })
      .click();
    await page.getByLabel("Код из письма").fill("123456");
    await page.getByText("Подтвердить код").click();
    await page.waitForURL(web + "/dashboard");
    await page.waitForLoadState("networkidle");
    assert.equal(verified, 1);
    assert.equal(telegram, 0);
    console.log("PASS Mini App email OTP to dashboard without Telegram login");
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
