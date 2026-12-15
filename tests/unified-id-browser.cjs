// Local Next build with NEXT_PUBLIC_SUPABASE_URL=https://identity.invalid.
// Every request is intercepted. No external auth, DNS or production data.
const assert = require("node:assert/strict");
const { chromium } = require("playwright-core");
const web = "https://app.tiyin.kz",
  local = "http://127.0.0.1:3000";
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
        email_confirmed_at: "2026-01-01",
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
          if (path === "/auth/v1/authorize")
            return route.fulfill({ status: 200, body: "provider" });
          if (path === "/auth/v1/recover" || path === "/auth/v1/logout")
            return json({});
          if (
            path === "/auth/v1/token" &&
            url.searchParams.get("grant_type") === "pkce"
          ) {
            if (!req.postDataJSON().code_verifier) return json({}, 400);
            return json({ ...session, access_token: "google-fixture" });
          }
          if (path === "/auth/v1/token") {
            logins++;
            return json(session);
          }
          if (path === "/auth/v1/user/identities/authorize") {
            return json({
              url: "https://identity.invalid/auth/v1/authorize?provider=google",
            });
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
      await page.getByRole("heading", { name: "TIYIN ID" }).waitFor();
      assert.equal(
        await page.getByRole("button", { name: /Telegram|код у бота/ }).count(),
        0,
      );
      assert.equal(await page.getByText(/^Я бизнес$|^Я клиент$/).count(), 0);
      await page.getByText("Войти по паролю", { exact: true }).click();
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
      user.identities = [
        { provider: "google", identity_data: { email_verified: true } },
      ];
      await page.goto(web + "/auth");
      await page.getByText("Продолжить через Google").click();
      await page.locator("input[type=checkbox]").check();
      const googleReq = page.waitForRequest((r) =>
        r.url().startsWith("https://identity.invalid/auth/v1/authorize"),
      );
      await page
        .getByRole("button", { name: "Продолжить через Google" })
        .click();
      const authUrl = new URL((await googleReq).url());
      assert.equal(
        authUrl.searchParams.get("redirect_to"),
        web + "/auth/callback",
      );
      assert.equal(
        authUrl.searchParams.get("code_challenge_method")?.toLowerCase(),
        "s256",
      );
      await page.waitForURL("https://identity.invalid/**");
      await page.goto(web + "/auth/callback?code=synthetic");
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
      await page.getByText("Получить код", { exact: true }).waitFor();
      assert.equal(await page.locator("[type=password]").count(), 0);
      assert.equal(signup, 0);
      await page.goto(web + "/auth/security?from=consumer");
      await page.getByText("Изменить пароль").waitFor();
      await page.getByText("Изменить пароль").click();
      await page.fill("[name=current]", "fixture-only");
      await page.fill("[name=password]", "updated-fixture");
      const update = page.waitForRequest(
        (r) => r.url().includes("/auth/v1/user") && r.method() === "PUT",
      );
      await page.click("form button[type=submit]");
      assert.equal(
        (await update).postDataJSON().current_password,
        "fixture-only",
      );
      await page.getByText("Пароль изменён.").waitFor();
      await page.getByText("Установить или восстановить пароль").click();
      const reset = page.waitForRequest((r) =>
        r.url().includes("/auth/v1/recover"),
      );
      await page.click("form button[type=submit]");
      assert.ok((await reset).postDataJSON().code_challenge);
      await page.goto(web + "/auth/callback?code=reset");
      await page.getByRole("heading", { name: "Новый пароль" }).waitFor();
      await page.fill("[name=password]", "fixture-reset");
      const changed = page.waitForRequest(
        (r) => r.url().includes("/auth/v1/user") && r.method() === "PUT",
      );
      await page.click("form button");
      assert.equal((await changed).postDataJSON().password, "fixture-reset");
      await page.waitForURL(web + "/auth?**");
      await page.goto(web + "/auth/callback?code=reset");
      await page.locator(".ui-panel [role=alert]").waitFor();
      console.log("PASS password recovery, replay denied");
      if (role === "client") {
        await page.goto(web + "/auth");
        await page.getByText("Продолжить через Google").click();
        await page.locator("input[type=checkbox]").check();
        await page
          .getByRole("button", { name: "Продолжить через Google" })
          .click();
        await page.waitForURL("https://identity.invalid/**");
        user.identities = [
          { provider: "google", identity_data: { email_verified: false } },
        ];
        const logout = page.waitForRequest((r) =>
          r.url().includes("/auth/v1/logout"),
        );
        await page.goto(web + "/auth/callback?code=unverified");
        await page.locator(".ui-panel [role=alert]").waitFor();
        assert.equal(
          new URL((await logout).url()).searchParams.get("scope"),
          "local",
        );
        console.log("PASS unverified Google email refused");
      }
      if (role === "business") {
        user.email = "tg_456@telegram.tiyin.kz";
        user.identities = [];
        await page.goto(web + "/auth");
        await page.getByText("Продолжить через Google").click();
        await page.locator("input[type=checkbox]").check();
        await page
          .getByRole("button", { name: "Продолжить через Google" })
          .click();
        await page.waitForURL("https://identity.invalid/**");
        user.identities = [
          { provider: "google", identity_data: { email_verified: true } },
        ];
        await page.goto(web + "/auth/callback?code=signin");
        await page.waitForURL(web + "/consumer/home");
        user.identities = [];
        await page.goto(web + "/auth/security");
        await page.getByText("Электронная почта").click();
        await page.getByText(/Не выходите из аккаунта/).waitFor();
        user.email = "previous@example.test";
        await page.reload();
        await page.getByText("Электронная почта").click();
        await page.fill("[type=email]", "personal@example.test");
        const mail = page.waitForRequest(
          (r) => r.url().includes("/auth/v1/user") && r.method() === "PUT",
        );
        await page.click("form button");
        const payload = (await mail).postDataJSON();
        assert.equal(payload.email, "personal@example.test");
        assert.ok(!payload.password && payload.code_challenge);
        await page.getByText(/Подтвердите оба адреса/).waitFor();
        user.email = payload.email;
        await page.goto(web + "/auth/callback?code=mail");
        await page.waitForURL(web + "/auth/security");
        await page.getByText("Изменить пароль").waitFor();
        await page
          .getByRole("button", { name: /Google/ })
          .first()
          .click();
        await page.getByRole("button", { name: "Подключить Google" }).click();
        await page.waitForURL("https://identity.invalid/**");
        user.identities = [
          { provider: "google", identity_data: { email_verified: true } },
        ];
        await page.goto(web + "/auth/callback?code=link");
        await page.waitForURL(web + "/auth/security");
        await page.getByText("Подключён", { exact: true }).first().waitFor();
        user.identities = [];
        await page.goto(web + "/auth/security");
        await page
          .getByRole("button", { name: /Google/ })
          .first()
          .click();
        const link = page.waitForRequest((r) =>
          r.url().includes("/user/identities/authorize"),
        );
        await page.getByRole("button", { name: "Подключить Google" }).click();
        assert.equal(
          new URL((await link).url()).searchParams.get("prompt"),
          "select_account",
        );
        await page.waitForURL("https://identity.invalid/**");
        user.id = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
        user.identities = [
          { provider: "google", identity_data: { email_verified: true } },
        ];
        const logout = page.waitForRequest((r) =>
          r.url().includes("/auth/v1/logout"),
        );
        await page.goto(web + "/auth/callback?code=other");
        await page.locator(".ui-panel [role=alert]").waitFor();
        assert.equal(
          new URL((await logout).url()).searchParams.get("scope"),
          "local",
        );
        assert.equal(profileWrites, 0);
        console.log(
          "PASS Google link mismatched UUID blocked and local session cleared",
        );
        console.log(
          "PASS technical mailbox deferred, personal mailbox replacement and Google linking with matching UUID",
        );
      }
      await page.close();
    }
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
