// Browser-facing TLS for the local stack. Secure cookies follow the real PWA flow.
const { readFileSync } = require("node:fs");
const { request } = require("node:http");
const { createServer } = require("node:https");

const directory = process.argv[2];
createServer({
  key: readFileSync(directory + "/checkout.key"),
  cert: readFileSync(directory + "/checkout.crt"),
}, (req, res) => {
  const upstream = request({
    hostname: "127.0.0.1",
    port: 3008,
    path: req.url,
    method: req.method,
    headers: { ...req.headers, "x-forwarded-proto": "https", "x-forwarded-host": "localhost:3445" },
  }, (reply) => {
    res.writeHead(reply.statusCode, reply.headers);
    reply.pipe(res);
  });
  upstream.on("error", () => {
    res.writeHead(503).end("Local application unavailable");
  });
  req.pipe(upstream);
}).listen(3445, "127.0.0.1");
