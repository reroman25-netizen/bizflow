"use strict";

const { Client } = require("pg");

const database = process.env.TIYIN_TELEGRAM_LISTEN_DATABASE_URL;
const secret = process.env.OUTBOX_WORKER_SECRET;
const url = new URL(process.env.TIYIN_TELEGRAM_PRIORITY_ORIGIN || "http://127.0.0.1:3000");
if (!database || !secret || url.username || url.password || url.pathname !== "/" || url.search || url.hash ||
    (url.protocol !== "https:" && !(url.protocol === "http:" && ["127.0.0.1", "localhost"].includes(url.hostname)))) {
  throw new Error("Invalid Telegram worker configuration");
}

let work, connection, reconnect, running = false, stopped = false, consecutiveEmpty = 0;
const wait = 1100; // The shared SQL claim also enforces minimum start spacing.

function wake(delay = 0) {
  if (stopped || running || work) return;
  work = setTimeout(() => { work = undefined; void drain(); }, delay);
}

async function drain() {
  running = true;
  try {
    const response = await fetch(new URL("/api/cron/telegram-priority", url), {
      method: "POST", headers: { authorization: "Bearer " + secret },
      signal: AbortSignal.timeout(18_000), redirect: "error",
    });
    if (!response.ok) throw new Error();
    const { claimed } = await response.json();
    consecutiveEmpty = claimed === 1 ? 0 : consecutiveEmpty + 1;
  } catch {
    console.warn("[telegram-priority] dispatch unavailable; cron will retry");
    consecutiveEmpty = 4;
  } finally {
    running = false;
    if (consecutiveEmpty < 4) wake(wait);
  }
}

async function listen() {
  const client = new Client({ connectionString: database, connectionTimeoutMillis: 5000, keepAlive: true,
    application_name: "tiyin-telegram-priority" });
  connection = client;
  function retry() {
    if (stopped || reconnect || connection !== client) return;
    connection = undefined;
    void client.end().catch(() => {});
    reconnect = setTimeout(() => { reconnect = undefined; if (!stopped) void listen(); }, 5000);
  }
  client.on("error", retry).on("end", retry);
  client.on("notification", ({ channel }) => {
    if (channel !== "tiyin_telegram_priority") return;
    consecutiveEmpty = 0;
    wake();
  });
  try {
    await client.connect();
    await client.query("LISTEN tiyin_telegram_priority");
    consecutiveEmpty = 0;
    wake();
  } catch { retry(); }
}

for (const signal of ["SIGINT", "SIGTERM"]) process.once(signal, () => {
  stopped = true;
  clearTimeout(work);
  clearTimeout(reconnect);
  void connection?.end().catch(() => {});
});

void listen();
