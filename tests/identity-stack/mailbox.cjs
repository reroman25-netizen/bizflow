// Run only on the private Docker test network. Holds synthetic mail in memory.
const net = require("node:net"),
  http = require("node:http");
const mail = new Map();
net
  .createServer((s) => {
    let buffer = "",
      recipient = "",
      data = false;
    const reply = (t) => s.write(t + "\r\n");
    reply("220 synthetic ESMTP");
    s.on("data", (b) => {
      buffer += b.toString();
      while (true) {
        if (data) {
          const end = buffer.indexOf("\r\n.\r\n");
          if (end < 0) return;
          const text = buffer
            .slice(0, end)
            .replace(/=\r\n/g, "")
            .replace(/=3D/g, "=")
            .replace(/&amp;/g, "&");
          const token =
            text.match(/>([0-9]{6})<\/p>/)?.[1] ??
            text.match(/[?&]token=([a-zA-Z0-9_-]+)/)?.[1];
          if (token) mail.set(recipient, token);
          buffer = buffer.slice(end + 5);
          data = false;
          reply("250 accepted");
          continue;
        }
        const end = buffer.indexOf("\r\n");
        if (end < 0) return;
        const line = buffer.slice(0, end);
        buffer = buffer.slice(end + 2);
        if (/^RCPT TO:/i.test(line)) recipient = line.match(/<([^>]+)>/)?.[1];
        if (line === "DATA") {
          data = true;
          reply("354 send");
        } else if (line === "QUIT") {
          reply("221 bye");
          s.end();
          return;
        } else reply("250 fixture");
      }
    });
  })
  .listen(1025);
http
  .createServer((req, res) => {
    if (req.url === "/otp.html") {
      res.setHeader("Content-Type", "text/html; charset=utf-8");
      return res.end(require("node:fs").readFileSync("/otp.html"));
    }
    const key = req.url.slice(1);
    if (!mail.has(key)) {
      res.writeHead(404);
      return res.end();
    }
    res.end(mail.get(key));
    mail.delete(key);
  })
  .listen(1026);
