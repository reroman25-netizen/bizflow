const { Pool } = require("pg");
let pool;
exports.appsPool = () => {
  if (pool) return pool;
  const url = process.env.TIYIN_APPS_DATABASE_URL;
  if (!url) throw Error("Missing app database");
  const u = new URL(url);
  if (
    !["postgres:", "postgresql:"].includes(u.protocol) ||
    u.username !== "tiyin_runtime" ||
    u.search ||
    u.hash
  )
    throw Error("Invalid app database");
  const socket = process.env.TIYIN_APPS_LOCAL_SOCKET;
  if (
    socket &&
    (!/^\/tmp\/a42-\w+$/.test(socket) ||
      u.hostname !== "localhost" ||
      u.password)
  )
    throw Error("Invalid socket");
  pool = new Pool({
    user: u.username,
    host: socket || u.hostname,
    password: decodeURIComponent(u.password),
    port: Number(u.port || 5432),
    database: u.pathname.slice(1),
    ssl: socket ? false : { rejectUnauthorized: true },
    max: 5,
    connectionTimeoutMillis: 4000,
    statement_timeout: 6000,
  });
  return pool;
};
