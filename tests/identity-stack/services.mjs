import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
const WebSocket = createRequire(import.meta.url)("next/dist/compiled/ws");
const headers = (token) => ({ authorization: "Bearer " + token });
const rest = "http://127.0.0.1:18998/company_probe";
const storage = "http://127.0.0.1:18500/object/";
async function insert(token, label, company) {
  const r = await fetch(rest, {
    method: "POST",
    headers: { ...headers(token), "content-type": "application/json" },
    body: JSON.stringify({ label, company }),
  });
  return r.status;
}
export async function checkServices(uuid, before, after, other) {
  const name = randomUUID();
  const path = "idprobe/" + uuid + "/" + name + ".txt";
  const send = (token, suffix = "") =>
    fetch(storage + path + suffix, {
      method: "POST",
      headers: { ...headers(token), "content-type": "text/plain" },
      body: name,
    });
  const read = (token) =>
    fetch(storage + "authenticated/" + path, { headers: headers(token) });
  assert.equal((await send(before)).status, 200, "owner upload");
  assert.equal(await (await read(after)).text(), name);
  assert.ok([400, 403, 404].includes((await read(other)).status));
  assert.ok([400, 403].includes((await send(other, "-foreign")).status));
  console.log(
    "PASS private Storage upload/read after refresh and foreign read denial",
  );
  assert.equal(await insert(other, name, uuid), 403);
  const ws = new WebSocket("ws://127.0.0.1:18400/socket/websocket?vsn=1.0.0", {
    headers: { "x-api-key": before, Host: "realtime-dev.localhost:4000" },
    handshakeTimeout: 5000,
  });
  const events = [],
    topic = "realtime:probe-" + name;
  const sendEvent = (event, payload, ref) =>
    ws.send(JSON.stringify({ topic, event, payload, ref }));
  ws.on("message", (data) => events.push(JSON.parse(data.toString())));
  const until = async (predicate) => {
    for (let n = 0; n < 100; n++) {
      if (events.some(predicate)) return;
      await sleep(100);
    }
    throw Error(
      "Realtime timeout " +
        JSON.stringify(
          events.map((e) => [
            e.event,
            e.payload.status,
            e.payload.message?.slice(0, 110),
          ]),
        ),
    );
  };
  try {
    await new Promise((ok, fail) => {
      ws.once("open", ok);
      ws.once("error", fail);
    });
    sendEvent(
      "phx_join",
      {
        access_token: before,
        config: {
          broadcast: { self: false },
          presence: { enabled: false },
          postgres_changes: [
            { event: "INSERT", schema: "public", table: "company_probe" },
          ],
        },
      },
      "1",
    );
    await until((e) => e.event === "system" && e.payload.status === "ok");
    for (const [i, token] of [before, after].entries()) {
      if (i) sendEvent("access_token", { access_token: after }, "2");
      const label = name + i;
      assert.equal(await insert(other, "foreign" + label), 201);
      assert.equal(await insert(token, label), 201);
      await until(
        (e) =>
          e.event === "postgres_changes" &&
          e.payload.data.record.label === label,
      );
    }
    const rows = await (await fetch(rest, { headers: headers(after) })).json();
    assert.ok(
      rows.length >= 2 &&
        rows.every((r) => r.company === uuid && r.buyer === uuid),
    );
    assert.ok(
      events
        .filter((e) => e.event === "postgres_changes")
        .every((e) => e.payload.data.record.company === uuid),
    );
    console.log("PASS PostgREST + Realtime two actors and refresh");
  } catch (error) {
    ws.terminate();
    throw error;
  }
  return async (short) => {
    try {
      const label = name + "-revoked";
      assert.equal(await insert(after, label), 201);
      await until(
        (e) =>
          e.event === "postgres_changes" &&
          e.payload.data.record.label === label,
      );
      console.log(
        "Observed live Realtime delivery before JWT expiry after grant revocation",
      );
      const post = await fetch(rest, { headers: headers(after) });
      const stored = await read(after);
      console.log(
        "After grant revocation, unexpired JWT: PostgREST",
        post.status,
        "Storage",
        stored.status,
      );
      if (short) {
        await sleep(13500);
        assert.ok(
          events.some(
            (e) =>
              e.event === "phx_close" ||
              e.event === "phx_error" ||
              (e.event === "system" && e.payload.status === "error"),
          ) || ws.readyState === WebSocket.CLOSED,
          "Realtime should reject expired JWT",
        );
        console.log("PASS expired Realtime channel closed or rejected");
        await sleep(30000);
        const restExpired = await fetch(rest, { headers: headers(after) });
        const objectExpired = await read(after);
        console.log(
          "After expiry: PostgREST",
          restExpired.status,
          "Storage",
          objectExpired.status,
        );
        assert.equal(restExpired.status, 401);
        assert.ok([400, 401, 403].includes(objectExpired.status));
      }
    } finally {
      ws.terminate();
    }
  };
}
