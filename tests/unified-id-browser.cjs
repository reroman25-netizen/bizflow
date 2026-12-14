// Local Next build with NEXT_PUBLIC_SUPABASE_URL=https://identity.invalid.
// Every request is intercepted. No external auth, DNS or production data.
const assert = require("node:assert/strict");
const { chromium } = require("playwright-core");
const web = "https://app.tiyin.kz",
  local = "http://127.0.0.1:3187";
(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.TIYIN_CHROMIUM || "/usr/bin/chromium",
    args: ["--no-sandbox"],
  });
  try {
    for (const role of ["business", "client"]) {
      const page = await browser.newPage({
        viewport: { width: 390, height: 844 },
        serviceWorkers: "block",
      });
      page.setDefaultTimeout(7000);
      const id =
        role === "business"
          ? "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
          : "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
      const user = {
        id,
        email: role + "@example.test",
        user_metadata: {},
        app_metadata: { provider: "email" },
        role: "authenticated",
        aud: "authenticated",
      };
      const session = {
        user,
        access_token: "fixture-" + role,
        refresh_token: "fixture",
        token_type: "bearer",
        expires_in: 3600,
      };
      let created,
        ownerFilter,
        profileWrites = 0,
        logins = 0,
        signup = 0,
        consumerToken;
      await page.route("**/*", async (route) => {
        const req = route.request(),
          url = new URL(req.url()),
          path = url.pathname;
        const json = (body, status = 200) =>
          route.fulfill({
            status,
            json: body,
            headers: { "access-control-allow-origin": "*" },
          });
        if (url.origin === "https://identity.invalid") {
          if (path === "/auth/v1/token") {
            logins++;
            return json(session);
          }
          if (path === "/auth/v1/user") return json(user);
          if (path === "/auth/v1/signup") {
            signup++;
            return json(
              {
                code: "user_already_exists",
                message: "User already registered",
              },
              422,
            );
          }
          if (path === "/rest/v1/profiles") {
            if (req.method() !== "GET") profileWrites++;
            return json([{ id, role, full_name: "Test" }]);
          }
          if (path === "/rest/v1/businesses") {
            if (req.method() === "POST") {
              created = req.postDataJSON();
              return json({ message: "fixture", code: "23505" }, 409);
            }
            ownerFilter = url.searchParams.get("owner_id");
            return json([]);
          }
          return json([]);
        }
        if (url.origin !== web) return route.abort();
        if (path === "/api/consumer") {
          consumerToken = req.headers().authorization;
          return json({
            account: { id, name: "Test", providers: ["email"] },
            companies: [],
            items: [],
            popular: [],
            orders: [],
            balances: [],
            chats: [],
          });
        }
        if (path.startsWith("/api/")) return json({ isAdmin: false });
        const response = await route.fetch({
          url: local + path + url.search,
          maxRedirects: 0,
        });
        return route.fulfill({ response });
      });
      await page.goto(web + "/auth?mode=business");
      await page.getByRole("heading", { name: "Вход в TIYIN ID" }).waitFor();
      assert.equal(await page.getByText(/^Я бизнес$|^Я клиент$/).count(), 0);
      await page.fill("[type=email]", user.email);
      await page.fill("[type=password]", "fixture-only");
      const consumerLoaded = page.waitForResponse(
        (r) =>
          r.url() === web + "/api/consumer" &&
          !!r.request().headers().authorization,
      );
      await page.click("form [type=submit]");
      await page.waitForURL(web + "/consumer/home");
      await consumerLoaded;
      assert.equal(consumerToken, "Bearer " + session.access_token);
      await page.goto(
        web +
          "/auth/callback?role=business#error=access_denied&error_description=Private",
      );
      await page.locator(".ui-panel [role=alert]").waitFor();
      assert.doesNotMatch(
        await page.locator(".ui-panel [role=alert]").innerText(),
        /Private/,
      );
      await page.evaluate(() => localStorage.clear());
      const oauthLoaded = page.waitForResponse(
        (r) =>
          r.url() === web + "/api/consumer" &&
          r.request().headers().authorization === "Bearer google-fixture",
      );
      user.app_metadata.provider = "google";
      await page.goto(
        web +
          "/auth/callback?role=client&from=consumer#access_token=google-fixture&refresh_token=synthetic&expires_in=3600&token_type=bearer&type=signup",
      );
      await oauthLoaded;
      await page.waitForURL(web + "/consumer/home");
      if (role === "client") {
        await page.goto(web + "/dashboard");
        await page.getByPlaceholder("Например: Ameli Shop").fill("Fixture");
        await page.locator("input[type=checkbox]").first().check();
        await page
          .getByRole("button", { name: "Создать кабинет и витрину" })
          .click();
        await page.getByText(/Такая короткая ссылка/).waitFor();
        assert.equal(ownerFilter, "eq." + id);
        assert.equal(created.owner_id, id);
      }
      assert.equal(logins, 1);
      assert.equal(signup, 0);
      assert.equal(profileWrites, 0);
      console.log(
        "PASS",
        role,
        "consumer login, callback, UUID preserved",
        created ? "and owner-scoped creation request" : "",
      );
      await page.goto(web + "/auth?tab=register");
      await page.fill("form input[type=text]", "Fixture");
      await page.fill("[type=email]", user.email);
      await page.fill("[type=password]", "fixture-only");
      await page.locator("input[type=checkbox]").first().check();
      await page.click("form [type=submit]");
      await page.getByText(/Если требуется подтверждение/).waitFor();
      assert.doesNotMatch(
        await page.locator("body").innerText(),
        /already registered/i,
      );
      await page.close();
    }
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
