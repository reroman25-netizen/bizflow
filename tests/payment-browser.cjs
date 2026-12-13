const { chromium } = require("playwright-core");
const assert = require("node:assert/strict");
(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.TIYIN_CHROMIUM || "/usr/bin/chromium",
    args: ["--no-sandbox"],
  });
  try {
    for (const bank of ["halyk", "freedom"])
      for (const booking of [false, true]) {
        const page = await browser.newPage({
          viewport: { width: 390, height: 844 },
          hasTouch: true,
          isMobile: true,
        });
        page.setDefaultTimeout(6000);
        const errors = [],
          attempts = [],
          orders = [];
        page.on("pageerror", (err) => errors.push(err.message));
        const id = "10000000-0000-4000-8000-000000000001";
        const method = bank === "halyk" ? "Halyk ePay" : "Freedom Pay";
        await page.route("**/*", async (r) => {
          const req = r.request(),
            url = new URL(req.url()),
            path = url.pathname;
          if (url.hostname !== "127.0.0.1") return r.abort();
          if (path.endsWith("/businesses") && req.method() === "GET") {
            const response = await r.fetch();
            return r.fulfill({
              response,
              json: (await response.json()).map((b) => ({
                ...b,
                [bank + "_api_enabled"]: true,
                storefront_template: booking ? "services" : "shop",
              })),
            });
          }
          if (path === "/api/orders") {
            const body = req.postDataJSON();
            assert.equal(body.paymentMethod, method);
            orders.push(body);
            return r.fulfill({
              json: {
                ok: true,
                orderId: id,
                orderCode: "TEST",
                requiresOnlinePayment: true,
                paymentProvider: bank,
              },
            });
          }
          if (path === "/api/orders/client-history")
            return r.fulfill({
              json: {
                orders: orders.length
                  ? [
                      {
                        id,
                        order_code: "TEST",
                        status: "new",
                        payment_status: "unpaid",
                        payment_method: method,
                        total_price: 5900,
                        items: [],
                        created_at: new Date().toISOString(),
                      },
                    ]
                  : [],
              },
            });
          if (path === "/api/payments/" + bank + "/init") {
            attempts.push(req.postDataJSON());
            return r.fulfill({
              status: 503,
              json: { error: "Банк временно недоступен" },
            });
          }
          if (path.startsWith("/api/")) return r.fulfill({ json: {} });
          return r.continue();
        });
        await page.goto("http://127.0.0.1:3000/atelier");
        if (booking)
          await page.getByText("Записаться", { exact: true }).first().click();
        else {
          await page
            .getByRole("button", { name: "Добавить в корзину", exact: true })
            .first()
            .click();
          await page.locator(".store-dock button").nth(2).click();
        }
        const name = booking ? "booking-form" : "checkout-form";
        const form = page.locator("#" + name);
        await form.getByPlaceholder("Ваше имя").fill("Тест");
        await form.locator("[type=tel]").fill("+77000000000");
        await form.locator("[type=checkbox]").check();
        await page.locator("button[form=" + name + "]").dblclick();
        await page.getByText(/Банк временно недоступен/).waitFor();
        await page.reload();
        await page.getByText("Оплатить заказ", { exact: true }).click();
        await page.getByText(/Банк временно недоступен/).waitFor();
        assert.equal(orders.length, 1);
        assert.equal(attempts.length, 2);
        assert.deepEqual(attempts[0], {
          orderId: id,
          orderCode: "TEST",
          businessId: "demo",
          slug: "atelier",
        });
        assert.deepEqual(attempts[0], attempts[1]);
        assert.deepEqual(errors, []);
        console.log("PASS", bank, booking ? "booking" : "cart");
        await page.close();
      }
  } finally {
    await browser.close();
  }
})();
