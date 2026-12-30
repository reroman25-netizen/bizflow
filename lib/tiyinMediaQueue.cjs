const { Pool } = require("pg");

let producer;

async function enqueueMedia(business, bucket, path) {
  const connectionString = process.env.TIYIN_MEDIA_PRODUCER_DATABASE_URL;
  if (!connectionString) throw new Error("TIYIN MEDIA producer is unconfigured");
  producer ??= new Pool({
    connectionString, max: 2, idleTimeoutMillis: 5_000, connectionTimeoutMillis: 3_000,
    statement_timeout: 3_000, allowExitOnIdle: true,
  });
  const { rows } = await producer.query("SELECT tiyin_media.enqueue($1, $2, $3) AS queued", [business, bucket, path]);
  return rows[0].queued;
}

module.exports = { enqueueMedia };
