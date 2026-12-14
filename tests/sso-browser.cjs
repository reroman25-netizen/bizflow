// Local fixture only. Chromium never contacts the displayed origins.
const { chromium } = require("playwright-core"),
  assert = require("node:assert/strict"),
  crypto = require("node:crypto");
const otp = process.argv.includes("--otp");
const auth = otp ? "http://127.0.0.1:18995" : "http://127.0.0.1:18999",
  site = "http://127.0.0.1:3200",
  center = "https://id.tiyin.kz";
(async () => {
  const password = crypto.randomUUID();
  const session = otp
    ? { user: { email: crypto.randomUUID() + "@example.org" } }
    : await (
        await fetch(auth + "/signup", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            email: crypto.randomUUID() + "@example.org",
            password,
          }),
        })
      ).json();
  assert.ok(session.user);
  session.expires_at = Math.floor(Date.now() / 1000) + 3000;
  const browser = await chromium.launch({
    executablePath: "/usr/bin/chromium",
    args: ["--no-sandbox"],
  });
  try {
    const page = await browser.newPage({
      serviceWorkers: "block",
      viewport: { width: 390, height: 844 },
    });
    page.setDefaultTimeout(8000);
    const key = "sb-identity-auth-token";
    let approved = 0,
      refreshes = 0,
      tamper = false,
      exchanges = 0;
    await page.route("**/*", async (route) => {
      const req = route.request(),
        u = new URL(req.url()),
        p = u.pathname + u.search;
      if (
        u.origin === "https://identity.invalid" &&
        u.pathname === "/rest/v1/profiles"
      )
        return route.fulfill({
          headers: {
            "access-control-allow-origin": "*",
            "access-control-allow-headers": "*",
          },
          json: [{ id: session.user.id }],
        });
      if (
        u.origin === "https://identity.invalid" &&
        p.startsWith("/auth/v1/")
      ) {
        const headers = {
          "access-control-allow-origin": req.headers().origin || "*",
          "access-control-allow-headers": "*",
          "access-control-allow-methods": "POST,GET,OPTIONS",
        };
        if (req.method() === "OPTIONS")
          return route.fulfill({ status: 204, headers });
        const response = await fetch(auth + p.slice(8), {
          method: req.method(),
          redirect: "manual",
          headers: {
            "content-type": "application/json",
            authorization: req.headers().authorization || "",
            origin:
              req
                .headers()
                .origin?.replace(center, "https://id.tiyin.invalid") || "",
          },
          body: req.postData() || undefined,
        });
        if (response.status === 302) {
          const to = new URL(response.headers.get("location"));
          assert.equal(to.origin, "https://id.tiyin.invalid");
          return route.fulfill({
            status: 302,
            headers: { location: center + to.pathname + to.search },
          });
        }
        if (otp && p.endsWith("/verify") && response.ok) {
          const verified = await response.clone().json();
          assert.equal(verified.user.email, session.user.email);
          session.user.id = verified.user.id;
        }
        if (p.endsWith("/consent")) approved++;
        if (
          p.endsWith("/oauth/token") &&
          req.postDataJSON().grant_type === "authorization_code"
        )
          exchanges++;
        if (tamper && p.startsWith("/auth/v1/oauth/authorizations/")) {
          const result = await response.json();
          const target = new URL(result.redirect_url);
          target.searchParams.set("state", "different");
          return route.fulfill({
            status: 200,
            headers,
            json: { redirect_url: target.href },
          });
        }
        if (
          p.endsWith("/oauth/token") &&
          req.postDataJSON().grant_type === "refresh_token"
        )
          refreshes++;
        return route.fulfill({
          status: response.status,
          headers,
          contentType: "application/json",
          body: await response.text(),
        });
      }
      if (
        ![center, "https://app.tiyin.kz", "https://tiyin.kz"].includes(u.origin)
      )
        return route.abort();
      if (req.isNavigationRequest() && !u.pathname.startsWith("/auth"))
        return route.fulfill({
          contentType: "text/html",
          body: "<main>OK</main>",
        });
      if (!p.startsWith("/auth") && !p.startsWith("/_next/"))
        return route.abort();
      const response = await route.fetch({ url: site + p, maxRedirects: 0 });
      return route.fulfill({ response });
    });
    for (const [origin, target] of [
      ["https://app.tiyin.kz", "/consumer/home"],
      ["https://tiyin.kz", "/dashboard"],
      ["https://tiyin.kz", "/demo?tiyin=orders"],
    ]) {
      await page.goto(origin + "/auth?returnTo=" + encodeURIComponent(target));
      await page.getByText("Войти через id.tiyin.kz", { exact: true }).click();
      if (target === "/consumer/home") {
        if (otp) {
          await page.getByText("Продолжить по электронной почте").click();
          await page.fill("[type=email]", session.user.email);
          const send = page.getByRole("button", {
            name: "Получить код",
            exact: true,
          });
          assert.ok(await send.isDisabled());
          await page.locator("input[type=checkbox]").check();
          await send.click();
          const input = page.getByLabel("Код из письма");
          await input.waitFor();
          assert.equal(
            await input.getAttribute("autocomplete"),
            "one-time-code",
          );
          assert.ok(await page.getByText(/Отправить снова через/).isDisabled());
          const code = await (
            await fetch("http://127.0.0.1:18127/" + session.user.email)
          ).text();
          assert.ok(/^\d{6}$/.test(code));
          await input.fill(code === "000000" ? "111111" : "000000");
          await page.getByText("Подтвердить код").click();
          await page.getByText(/Код не подходит/).waitFor();
          await input.evaluate((el, value) => {
            const clipboardData = new DataTransfer();
            clipboardData.setData(
              "text",
              value.slice(0, 3) + " " + value.slice(3),
            );
            el.dispatchEvent(
              new ClipboardEvent("paste", {
                clipboardData,
                bubbles: true,
                cancelable: true,
              }),
            );
          }, code);
          assert.ok((await input.inputValue()) === code);
          await page.getByText("Подтвердить код").click();
          console.log(
            "PASS consent, SMTP code, cooldown, wrong code and paste",
          );
        } else {
          await page.getByText("Войти по паролю", { exact: true }).click();
          await page.locator('input[type="email"]').fill(session.user.email);
          await page.locator('input[type="password"]').fill(password);
          await page.locator('form button[type="submit"]').click();
        }
      }
      if (!target.includes("demo"))
        await page
          .getByRole("button", { name: "Продолжить", exact: true })
          .click();
      await page.waitForURL(origin + target);
      const user = await page.evaluate(
        (k) => JSON.parse(localStorage.getItem(k)).user.id,
        key,
      );
      assert.equal(user, session.user.id);
      console.log("PASS", target, "SSO");
    }
    assert.equal(approved, 2);
    await page.evaluate((k) => {
      let s = JSON.parse(localStorage.getItem(k));
      s.expires_at = 1;
      localStorage.setItem(k, JSON.stringify(s));
    }, key);
    await page.goto("https://tiyin.kz/auth/sso");
    await page.waitForFunction(
      (k) => JSON.parse(localStorage.getItem(k))?.expires_at > 1,
      key,
      { timeout: 8000 },
    );
    assert.equal(refreshes, 1);
    console.log("PASS SDK OAuth refresh");
    assert.equal(exchanges, 3);
    tamper = true;
    await page.goto("https://tiyin.kz/auth");
    await page.getByText("Войти через id.tiyin.kz", { exact: true }).click();
    await page.getByText(/Сеанс не подтверждён/).waitFor();
    assert.equal(exchanges, 3);
    console.log("PASS mismatched state blocked before exchange");
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e.message.split("?")[0].slice(0, 260));
  process.exitCode = 1;
});
