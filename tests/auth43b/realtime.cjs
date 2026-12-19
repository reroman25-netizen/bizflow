const assert = require("node:assert/strict");
const { jwt } = require("./rest.cjs");
const WebSocket = require("next/dist/compiled/ws");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function main() {
  const db = new (require("pg").Client)({
    host: process.env.A42_SOCKET + "/socket",
    port: 18542,
    user: "postgres",
    database: "postgres",
    ssl: false,
  });
  await db.connect();
  let ws;
  try {
    await db.query(`create table public.channel_test(id serial primary key, label text, listed boolean);alter table channel_test enable row level security;
 grant select on channel_test to authenticated;
 create policy only_listed on channel_test for select to authenticated using(listed);
 alter publication supabase_realtime add table channel_test;`);
    const key = jwt("authenticated", require("crypto").randomUUID());
    ws = new WebSocket("ws://127.0.0.1:18400/socket/websocket?vsn=1.0.0", {
      headers: { "x-api-key": key, Host: "realtime-dev.localhost:4000" },
      handshakeTimeout: 5000,
    });
    const events = [];
    ws.on("message", (data) => events.push(JSON.parse(data.toString())));
    await new Promise((ok, fail) => {
      ws.once("open", ok);
      ws.on("error", fail);
    });
    ws.send(
      JSON.stringify({
        topic: "realtime:check",
        event: "phx_join",
        ref: "1",
        payload: {
          access_token: key,
          config: {
            broadcast: { self: false },
            presence: { enabled: false },
            postgres_changes: [
              { schema: "public", table: "channel_test", event: "INSERT" },
            ],
          },
        },
      }),
    );
    async function until(fn) {
      for (let i = 0; i < 100; i++) {
        if (events.some(fn)) return;
        await sleep(100);
      }
      throw Error(
        "Realtime timeout " +
          JSON.stringify(
            events
              .slice(0, 4)
              .map((e) => [
                e.event,
                e.payload.status,
                e.payload.message?.slice(0, 80),
              ]),
          ),
      );
    }
    await until((e) => e.event === "system" && e.payload.status === "ok");
    await db.query(
      "insert into channel_test(label,listed) values('private',false),('open',true)",
    );
    await until(
      (e) =>
        e.event === "postgres_changes" &&
        e.payload.data.record.label === "open",
    );
    await sleep(400);
    assert.deepEqual(
      events
        .filter((e) => e.event === "postgres_changes")
        .map((e) => e.payload.data.record.label),
      ["open"],
    );
    console.log(
      "PASS Realtime Postgres Changes published control delivered, private event excluded",
    );
  } finally {
    ws?.terminate();
    await db.end();
  }
}
main().catch((e) => {
  console.error(e.message.slice(0, 250));
  process.exitCode = 1;
});
