// Separate Node processes share only the disposable PostgREST endpoint.
const { jwt } = require("./rest.cjs");
const assert = require("node:assert/strict");
const { execFile } = require("node:child_process");
const child = async (cmd) => {
  const r = await fetch("http://127.0.0.1:18998/rpc/tiyin_attempt", {
    method: "POST",
    headers: {
      Authorization: "Bearer " + jwt("service_role"),
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      cmd,
      ticket: "race",
      browser_key: "one",
      destination: "os",
      address: "race@example.org",
      pin: "fixture",
      verifier_in: null,
    }),
  });
  assert.equal(r.status, 200);
  console.log(Boolean(await r.json()));
};
if (require.main === module) child(process.argv[2]);
else
  module.exports = async () => {
    const run = (cmd) =>
      new Promise((ok, fail) =>
        execFile(process.execPath, [__filename, cmd], (e, out) =>
          e ? fail(e) : ok(out.trim()),
        ),
      );
    for (const cmd of ["reserve", "claim"]) {
      const results = await Promise.all([run(cmd), run(cmd)]);
      assert.deepEqual(results.sort(), ["false", "true"]);
      if (cmd === "reserve") assert.equal(await run("ready"), "true");
    }
    console.log("PASS two processes reserve and consume once");
  };
