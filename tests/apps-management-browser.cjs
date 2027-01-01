const assert = require("node:assert/strict");
module.exports = async (p, second, shot = async () => {}) => {
  const dock = p.locator(".tb-nav").getByText("Сервисы", { exact: true });
  if (await dock.isVisible()) await dock.click();
  else
    await p
      .locator(".tb-sidebar-nav")
      .getByRole("button", { name: /Сервисы/ })
      .click();
  await p.locator(".service-tile").getByText("Мои приложения").click();
  await p.getByLabel("Открыть Atelier").click();
  const manage = () => p.locator(".ta-dock").getByText("Управление").click();
  await manage();
  const dlg = p.locator("dialog");
  const open = async (title) => {
    await p.locator(".ta-space").getByText(title, { exact: true }).click();
    await dlg.locator(".am-settings").waitFor();
  };
  const toggle = (name) => dlg.getByRole("switch", { name, exact: true });
  const set = async (name, on) => {
    const b = toggle(name);
    if ((await b.getAttribute("aria-checked")) !== String(on)) await b.click();
  };
  const save = async () => {
    await dlg.getByText("Сохранить", { exact: true }).click();
    await dlg.waitFor({ state: "detached" });
  };
  const close = async () => {
    await dlg.getByRole("button", { name: "Закрыть", exact: true }).click();
    await dlg.waitFor({ state: "detached" });
  };
  await shot("manage");
  await open("Оплата");
  assert.ok(await toggle("Freedom Pay").isDisabled());
  await set("Kaspi Pay", true);
  await set("При получении", true);
  await set("Halyk ePay", false);
  await shot("payments");
  await save();
  await open("Доставка");
  await set("Самовывоз", true);
  await set("Свой курьер", true);
  await dlg.getByLabel("Адрес самовывоза").fill("Алматы, пр. Абая, 44");
  await dlg.getByLabel("Стоимость, ₸", { exact: true }).fill("1200");
  await dlg.getByLabel("Мин. заказ, ₸").fill("5000");
  await shot("delivery");
  await save();
  await open("Бонусы");
  await set("Участие в программе", true);
  await shot("loyalty");
  await save();
  await open("Информация о приложении");
  await dlg
    .getByLabel("Описание")
    .fill("Керамика ручной работы и мастер-классы");
  await dlg.getByRole("button", { name: "Логотип 1", exact: true }).click();
  await dlg.getByLabel("Короткое имя PWA").fill("Atelier");
  await dlg.getByLabel("Код цвета").fill("#125f83");
  await dlg.getByLabel("Изображение для").selectOption("pwaIcon");
  await dlg.getByRole("button", { name: "Иконка 1", exact: true }).click();
  await shot("profile");
  await save();
  await open("Оплата");
  assert.equal(await toggle("Kaspi Pay").getAttribute("aria-checked"), "true");
  await close();
  await open("Доставка");
  assert.equal(
    await dlg.getByLabel("Стоимость, ₸", { exact: true }).inputValue(),
    "1200",
  );
  await close();
  await open("Информация о приложении");
  await dlg.getByRole("img", { name: "Логотип" }).waitFor();
  assert.equal(await dlg.getByLabel("Короткое имя PWA").inputValue(), "Atelier");
  assert.equal(await dlg.getByLabel("Код цвета").inputValue(), "#125f83");
  await close();
  for (const name of ["Клиенты", "Регистрация", "Продвижение"]) {
    await p.locator(".ta-space").getByText(name, { exact: true }).click();
    await dlg.getByText("Ожидает подключения").waitFor();
    await close();
  }
  await p.locator(".ta-name").click();
  await dlg.getByText(second, { exact: true }).click();
  await manage();
  await open("Оплата");
  assert.equal(await toggle("Kaspi Pay").getAttribute("aria-checked"), "false");
  await close();
};

// Simulate two devices opening the same revision before the first writes.
module.exports.concurrent = async (first, second) => {
  const settings = async (p) => {
    await p.locator(".tb-nav").getByText("Сервисы", { exact: true }).click();
    await p.locator(".service-tile").getByText("Мои приложения").click();
    await p.getByLabel("Открыть Atelier").click();
    await p.locator(".ta-dock").getByText("Управление").click();
    await p.locator(".ta-space").getByText("Информация о приложении").click();
    await p.locator("dialog textarea").waitFor();
  };
  await Promise.all([settings(first), settings(second)]);
  const description = (p) => p.locator("dialog textarea");
  const save = (p) =>
    p.locator("dialog").getByText("Сохранить", { exact: true }).click();
  await description(first).fill("Сохранено первым устройством");
  await description(second).fill("Моя локальная версия");
  await save(first);
  await first.locator("dialog").waitFor({ state: "detached" });
  await save(second);
  await second
    .locator("dialog")
    .getByText(/Настройки изменены на другом устройстве/)
    .waitFor();
  assert.equal(await description(second).inputValue(), "Моя локальная версия");
  await second
    .locator("dialog")
    .getByText("Отменить мои правки и обновить")
    .click();
  await second.waitForFunction(
    () =>
      document.querySelector("dialog textarea")?.value ===
      "Сохранено первым устройством",
  );
  await first.reload();
  await settings(first);
  assert.equal(
    await description(first).inputValue(),
    "Сохранено первым устройством",
  );
};
