const assert = require("node:assert/strict");
module.exports = async ({
  call,
  query,
  exec,
  a,
  b,
  original,
  id,
  other,
  photo,
  otherPhoto,
}) => {
  const get = async (app = original, token = "one", tenant = a) =>
    call("management", { id: app }, token, tenant);
  const write = (app, expected, section, value, token = "one", tenant = a) =>
    call("configure", { id: app, expected, section, value }, token, tenant);
  const pay = {
    kaspi: true,
    halyk: true,
    freedom: false,
    manual: false,
    cash: true,
  };
  const ship = {
    pickup: true,
    courier: true,
    yandex: true,
    address: "Абая, 11",
    price: 1400,
    minimum: 2000,
    free: 15000,
    mode: "fixed",
  };
  await exec("begin");
  const base = (await get()).data;
  assert.equal(base.revision, 0);
  assert.equal(base.caps.halyk, "test");
  assert.equal(base.caps.freedom, "missing");
  assert.equal(base.caps.yandex, "test");
  assert.equal(base.defaults.price, 1500);
  assert.equal((await get(other)).status, 404);
  assert.equal((await get(original, "two", b)).status, 404);
  assert.equal((await get(original, "two", a)).status, 403);
  assert.equal((await get(original, "bad")).status, 401);
  assert.equal(
    (await write(original, 0, "payments", pay, "two", b)).status,
    404,
  );
  assert.equal(
    (await write(other, 0, "bonuses", { bonuses: true }, "two", b)).status,
    422,
  );
  assert.equal((await write(other, 0, "delivery", ship, "two", b)).status, 422);
  assert.equal((await write(other, 0, "payments", pay, "two", b)).status, 422);
  assert.equal(
    (await write(original, 0, "payments", { ...pay, freedom: true })).status,
    422,
  );
  assert.equal(
    (await write(original, 0, "payments", { ...pay, secret: "bad" })).status,
    400,
  );
  assert.equal(
    (await write(original, 0, "payments", { ...pay, halyk: "true" })).status,
    400,
  );
  assert.equal(
    (await write(original, 0, "delivery", { ...ship, price: -100 })).status,
    400,
  );
  assert.equal(
    (await write(original, 0, "delivery", { ...ship, mode: "html" })).status,
    400,
  );
  assert.equal(
    (await write(original, 0, "delivery", { ...ship, yandex_api_token: "x" }))
      .status,
    400,
  );
  assert.equal((await write(original, 0, "fake", {})).status, 400);
  const profile = {
    name: "Ателье",
    shop: true,
    description: "Авторская керамика",
    hours: "09–18",
    telegram: "@atelier",
    logo: "p_" + photo + "_webp",
    pwaIcon: "p_" + photo + "_webp",
    pwaShortName: "Ателье",
    brandColor: "#125f83",
  };
  assert.equal(
    (
      await write(original, 0, "profile", {
        ...profile,
        logo: "p_" + otherPhoto + "_webp",
      })
    ).status,
    422,
  );
  assert.equal(
    (
      await write(original, 0, "profile", {
        ...profile,
        instagram: "javascript:alert(1)",
      })
    ).status,
    400,
  );
  assert.equal(
    (await write(original, 0, "profile", { ...profile, description: "<b>" }))
      .status,
    400,
  );
  assert.equal((await write(original, 0, "profile", { ...profile,
    pwaIcon: "p_" + otherPhoto + "_webp",
  })).status, 422);
  assert.equal((await write(original, 0, "profile", { ...profile, brandColor: "red" })).status, 400);
  assert.equal((await write(original, 0, "profile", { ...profile, pwaShortName: "Long storefront name" })).status, 400);
  const first = await write(original, 0, "payments", pay);
  assert.equal(first.status, 200);
  assert.deepEqual((await get()).data.payments, pay);
  assert.deepEqual((await get(id)).data.payments, {});
  assert.equal((await write(original, 0, "delivery", ship)).status, 409);
  assert.equal(
    (
      await call("settings", {
        id: original,
        name: "stale",
        shop: false,
        expected: 0,
      })
    ).status,
    409,
  );
  assert.equal((await write(original, 1, "delivery", ship)).status, 200);
  const different = {
    pickup: true,
    courier: false,
    yandex: false,
    address: "Другая точка",
    price: 500,
  };
  assert.equal((await write(id, 1, "delivery", different)).status, 200);
  assert.deepEqual((await get(id)).data.delivery, different);
  assert.deepEqual((await get()).data.delivery, ship);
  assert.equal(
    (await write(original, 2, "bonuses", { bonuses: true })).status,
    200,
  );
  assert.equal((await get()).data.bonuses.bonuses, true);
  assert.equal(
    (await write(original, 3, "bonuses", { bonuses: false })).status,
    200,
  );
  assert.equal((await get()).data.bonuses.bonuses, false);
  assert.equal((await write(original, 4, "profile", profile)).status, 200);
  await exec(`reset role;
 update tiyin_apps.services set settings=settings||'{"secret":"private-key"}' where app_id='${original}' and service='payments';
 update tiyin_apps.apps set settings=jsonb_set(settings,'{profile,api_token}','"private-value"') where id='${original}';
 set role service_role`);
  const saved = (await get()).data;
  assert.equal(saved.profile.logo, profile.logo);
  const homeApps = (await call("list", { logos: "1" })).data;
  const logo = homeApps.find((app) => app.id === original).logoUrl;
  assert.equal(logo, "https://fixture.invalid/" + a + "/products/" + photo + ".webp");
  assert.equal(homeApps.find((app) => app.id === id).logoUrl, undefined);
  const otherApps = (await call("list", { logos: "1" }, "two", b)).data;
  assert(!otherApps.some((app) => app.id === original || app.logoUrl === logo));
  assert.equal(saved.profile.pwaIcon, profile.pwaIcon);
  assert.equal(saved.profile.pwaShortName, profile.pwaShortName);
  assert.equal(saved.profile.brandColor, profile.brandColor);
  assert.equal((await get(id)).data.profile.brandColor, undefined);
  const [legacy] = await query("select public.tiyin_apps_management($1,'management',$2,$3) as data", [
    (await query("select owner_id from public.businesses where id=$1", [a]))[0].owner_id, original, { business: a },
  ]);
  assert.equal(legacy.data.profile.pwaShortName, undefined);
  await exec("savepoint legacy_profile_edit");
  const { pwaIcon, pwaShortName, brandColor, ...oldFields } = profile;
  await query("select public.tiyin_apps_management($1,'configure',$2,$3)", [
    (await query("select owner_id from public.businesses where id=$1", [a]))[0].owner_id,
    original, { business: a, section: "profile", expected: 5, value: oldFields },
  ]);
  assert.equal((await get()).data.profile.pwaShortName, profile.pwaShortName);
  await exec("rollback to savepoint legacy_profile_edit");
  await exec("release savepoint legacy_profile_edit");
  assert.equal(saved.name, profile.name);
  assert.equal(saved.profile.address, undefined);
  assert.equal(saved.defaults.address, "Алматы, пр. Абая, 44");
  assert.equal((await get(id)).data.name, "New");
  for (const reply of [base, saved, first.data, (await get(id)).data]) {
    assert.doesNotMatch(
      JSON.stringify(reply),
      /private|secret|api_token|merchant_id|terminal_id|client_id|kaspi_pay_link/i,
    );
  }
  await exec(
    `reset role;update public.businesses set address='Новый адрес',plan_tier='base' where id='${a}';set role service_role`,
  );
  const changed = (await get()).data;
  assert.equal(changed.defaults.address, "Новый адрес");
  assert.equal(changed.delivery.address, ship.address);
  assert.equal(changed.caps.halyk, "plan");
  assert.equal(changed.caps.yandex, "plan");
  assert.equal((await write(original, 5, "payments", pay)).status, 422);
  assert.equal((await write(original, 5, "delivery", ship)).status, 422);
  assert.equal(
    (
      await write(original, 5, "payments", {
        ...pay,
        halyk: false,
        kaspi: false,
      })
    ).status,
    200,
  );
  assert.equal((await get()).data.payments.kaspi, false);
  assert.equal((await get()).data.payments.halyk, false);
  assert.equal((await get()).data.caps.kaspi, "ready");
  assert.equal((await get()).data.revision, 6);
  await exec("rollback");
};
