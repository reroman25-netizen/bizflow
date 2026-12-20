const fs = require("node:fs"),
  assert = require("node:assert/strict");
const socket = process.env.TIYIN_APPS_LOCAL_SOCKET;
assert.match(socket, /^\/tmp\/a42-\w+$/);
const { coffee } = JSON.parse(fs.readFileSync(socket + "/bindings"));
const server = "http://127.0.0.1:3000";
(async () => {
  const login = await fetch(
    server + "/local-supabase/auth/v1/token?grant_type=password",
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        email: "ownerapps@example.org",
        password: process.env.TIYIN_TEST_OWNER_PASSWORD,
      }),
    },
  );
  assert.ok(login.ok);
  const headers = {
    Authorization: "Bearer " + (await login.json()).access_token,
    "x-tiyin-business": coffee.business,
    "content-type": "application/json",
  };
  async function api(
    action,
    fields,
    read = false,
    status = action === "create" ? 201 : 200,
  ) {
    const body = { action, ...fields };
    const r = await fetch(
      server +
        "/api/dashboard/apps" +
        (read ? "?" + new URLSearchParams(body) : ""),
      {
        method: read ? "GET" : "POST",
        headers,
        body: read ? undefined : JSON.stringify(body),
      },
    );
    assert.equal(r.status, status, action);
    return r.json();
  }
  const files = [];
  for (const file of ["arch.webp", "arch.mp4"]) {
    const upload = (business) =>
      fetch(server + "/api/dashboard/slide-media", {
        method: "POST",
        headers: {
          ...headers,
          "x-business-id": business,
          "content-type": "application/octet-stream",
        },
        body: fs.readFileSync("tests/pwa/assets/" + file),
      });
    assert.equal((await upload(crypto.randomUUID())).status, 403);
    const result = await upload(coffee.business);
    assert.equal(result.status, 200, file);
    const { url } = await result.json();
    files.push(url);
    const object = await fetch(server + new URL(url).pathname);
    assert.equal(object.status, 200, "public media");
  }
  const { assets } = await api("media", { id: coffee.app }, true);
  const [photo, video] = files.map(
    (url) => assets.find((a) => a.url === url).id,
  );
  const name = "Forma " + crypto.randomUUID().slice(0, 6);
  const { id } = await api("create", { name, shop: false });
  const { revision } = await api("management", { id }, true);
  await api("configure", {
    id,
    section: "profile",
    value: { name, shop: false, logo: photo },
    expected: revision,
  });
  const doc = {
    version: 1,
    theme: "clay",
    menu: false,
    catalog: false,
    pages: [
      {
        title: "Студия",
        blocks: [
          { kind: "image", text: "Студия", media: photo },
          { kind: "slide", text: "Наши работы", media: video },
        ],
      },
    ],
  };
  await api("save", { id, expected: 1, document: doc });
  await api("save", { id, expected: 1, document: doc }, false, 409);
  const path = server + "/apps/" + id + "/";
  assert.equal((await fetch(path + "view")).status, 404);
  await api("publish", { id, expected: 2 });
  const view = await (await fetch(path + "view")).json();
  assert.equal(view.assets.length, 2);
  assert.equal(view.profile.logo, photo);
  assert.equal(view.checkout, false);
  assert.equal(view.design.menu, false);
  const icon = await fetch(path + "192.png");
  assert.equal(icon.status, 200);
  const saved = await api("history", { id, revision: 3 }, true);
  await api("save", { id, expected: 3, document: { ...doc, theme: "forest" } });
  assert.equal(
    (await (await fetch(path + "view")).json()).design.theme,
    "clay",
  );
  await api("publish", { id, expected: 4 });
  assert.equal(
    (await (await fetch(path + "view")).json()).design.theme,
    "forest",
  );
  await api("save", { id, expected: 5, document: saved.document });
  const restored = await api("publish", { id, expected: 6 });
  assert.equal(restored.published, 7);
  assert.equal(
    (await (await fetch(path + "view")).json()).design.theme,
    "clay",
  );
  console.log("PASS restore as a new revision");
  console.log(
    "PASS Next media, video, logo, ownership, draft, conflict and publish",
    id,
  );
})().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
