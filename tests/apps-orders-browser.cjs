// Exercise the actual Dashboard with a synthetic business, no real writes.
const assert = require("node:assert/strict");
module.exports = async (p, second, shot = async () => {}) => {
  const nav = async (name) => {
    const dock = p.locator(".tb-nav").getByText(name, { exact: true });
    if (await dock.isVisible()) return dock.click();
    return p
      .locator(".tb-sidebar-nav")
      .getByRole("button", { name: new RegExp(name) })
      .click();
  };
  const tap = (name) =>
    p.locator("main").getByText(name, { exact: true }).last().click();
  const cards = p.locator(".ui-order");
  const amount = async (value) => {
    await p.locator(".finance .tb-amount").filter({ hasText: value }).waitFor();
    assert.equal(
      (await p.locator(".finance .tb-amount").innerText()).replace(/\s/g, ""),
      value.replace(/\s/g, ""),
    );
  };
  await nav("Финансы");
  await tap("7Д");
  await amount("191 000 ₸");
  await shot("finance");
  await nav("Входящие");
  await cards.first().waitFor();
  assert.equal(await cards.count(), 10);
  await tap("Архив (3)");
  assert.equal(await cards.count(), 3);
  await nav("Сервисы");
  await p.locator(".service-tile").getByText("Мои приложения").click();
  await p.getByLabel("Открыть Atelier").click();
  await amount("77 000 ₸");
  assert.equal(await p.locator(".ta-space").count(), 1);
  assert.deepEqual(await p.locator(".ta-statuses strong").allTextContents(), [
    "1",
    "1",
    "4",
    "1",
  ]);
  assert.deepEqual(
    (await p.locator(".finance .tb-metrics strong").allTextContents()).map(
      (x) => x.replace(/\s/g, ""),
    ),
    ["7", "5", "15400₸"],
  );
  await shot("home");
  await tap("Сегодня");
  await amount("0 ₸");
  await tap("30 дней");
  await amount("117 000 ₸");
  await nav("Заказы");
  await cards.first().waitFor();
  assert.equal(await cards.count(), 8);
  for (const row of await cards.allTextContents())
    assert.match(row, /A-104[1-8]/);
  assert.equal(await cards.locator("select").first().inputValue(), "new");
  await shot("orders");
  // A rejected refresh must clear even previously loaded cards without falling back to the global feed.
  await p.route(
    "**/api/dashboard/apps?action=orders&*",
    (route) => route.fulfill({ status: 403, json: { error: "rejected" } }),
    { times: 1 },
  );
  await p.evaluate(() => window.dispatchEvent(new Event("focus")));
  await p.getByText("Не удалось загрузить заказы приложения.").waitFor();
  assert.equal(await cards.count(), 0);
  await tap("Повторить");
  await cards.first().waitFor();
  assert.equal(await cards.count(), 8);
  await tap("Посмотреть чек");
  await p.locator("dialog[open]").waitFor();
  await p
    .locator("dialog")
    .getByRole("button", { name: "Закрыть", exact: true })
    .click();
  await p.locator("dialog").waitFor({ state: "detached" });
  const search = p.getByLabel("Поиск заказов");
  await search.fill("алия");
  assert.equal(await cards.count(), 1);
  assert.match(await cards.first().innerText(), /A-1047/);
  await search.fill("S-2030");
  assert.equal(await cards.count(), 0);
  await search.clear();
  await p
    .locator(".ui-filter-row")
    .getByText("Telegram", { exact: true })
    .click();
  assert.equal(await cards.count(), 1);
  await p.locator(".ta-name").click();
  await p.locator("dialog").getByText(second, { exact: true }).click();
  await amount("85 000 ₸");
  await shot("studio");
  await nav("Заказы");
  await cards.first().waitFor();
  assert.equal(await cards.count(), 2);
  assert.equal(await search.inputValue(), "");
  for (const row of await cards.allTextContents()) assert.match(row, /S-20/);
  const back = () =>
    p
      .locator(".ta-space")
      .getByRole("button", { name: "Назад", exact: true })
      .click();
  await back();
  await back();
  await back();
  await nav("Финансы");
  await tap("7Д");
  await amount("191 000 ₸");
};
