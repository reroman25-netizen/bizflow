// Run with tests/storefront-fixture.cjs and a local dev server using the fixture Supabase URL.
const { chromium } = require(
  process.env.TIYIN_PLAYWRIGHT_MODULE || "playwright-core",
);
const assert = require("node:assert/strict");
(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.TIYIN_CHROMIUM || "/usr/bin/chromium",
    args: ["--no-sandbox"],
  });
  try {
    const page = await browser.newPage({
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
    });
    page.setDefaultTimeout(12000);
    const user = {
      id: "10000000-0000-4000-8000-000000000002",
      email: "alex@example.com",
      email_confirmed_at: "2026-01-01",
      user_metadata: { full_name: "Александр" },
    };
    let documents = 0,
      otp = 0,
      verified = 0;
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.route("**/*", (r) => {
      const req = r.request(),
        url = new URL(req.url()),
        path = url.pathname;
      if (url.hostname !== "127.0.0.1") return r.abort();
      if (req.resourceType() === "document") documents++;
      const reply = (json) =>
        r.fulfill({
          json,
          headers: {
            "access-control-allow-origin": "*",
            "access-control-allow-methods": "POST,GET,OPTIONS",
            "access-control-allow-headers": "*",
          },
        });
      if (req.method() === "OPTIONS") return reply({});
      if (path === "/auth/v1/otp") {
        otp++;
        return reply({});
      }
      if (path === "/auth/v1/verify") {
        verified++;
        return reply({
          access_token: "fixture",
          token_type: "bearer",
          refresh_token: "fake",
          expires_in: 3600,
          user,
        });
      }
      if (path === "/auth/v1/user") return reply(user);
      if (path === "/rest/v1/profiles")
        return reply([
          { id: user.id, full_name: user.user_metadata.full_name },
        ]);
      if (path === "/api/storefront/cashback") {
        assert.equal(url.searchParams.has("phone"), false);
        return reply({
          ok: true,
          enabled: true,
          percent: 5,
          maxRedeemPercent: 50,
          bonusBalance: req.headers().authorization ? 1250 : 0,
          transactions: [],
        });
      }
      if (path.startsWith("/api/")) return reply({});
      return r.continue();
    });
    await page.goto(
      "http://127.0.0.1:" + (process.env.PORT || 3000) + "/atelier",
    );
    await page.addStyleTag({
      content: "nextjs-portal{display:none!important}",
    });
    const click = (label) =>
      page.getByText(label, { exact: true }).first().click();
    await page
      .getByRole("button", { name: "Добавить в корзину", exact: true })
      .first()
      .click();
    await page.getByRole("button", { name: /^Корзина, 1/ }).click();
    await click("Войти");
    await click("Электронная почта");
    await page.locator("input[type=email]").fill(user.email);
    await page.locator(".shop-identity input[type=checkbox]").check();
    await click("Получить код");
    await page.getByLabel("Код из письма").fill("111111");
    await click("Подтвердить код");
    await page.locator(".shop-identity").waitFor({ state: "detached" });
    await page.getByText("Вечер в Алматы", { exact: true }).last().waitFor();
    await page.keyboard.press("Escape");
    await click("Профиль");
    await page.getByText(user.email).waitFor();
    await click("Мои заказы");
    await page.getByRole("heading", { name: "Мои заказы" }).waitFor();
    assert.deepEqual([otp, verified, documents], [1, 1, 1]);
    assert.deepEqual(errors, []);
    console.log("PASS in-place OTP, cart, profile and orders");
  } finally {
    await browser.close();
  }
})();
