const http = require("http");
const fs = require("fs");
const path = require("path");

const html = fs.readFileSync(path.join(__dirname, "index.html"));
const headers = {
  "content-type": "text/html; charset=utf-8",
  "cache-control": "public, max-age=300",
  "x-content-type-options": "nosniff",
  "referrer-policy": "strict-origin-when-cross-origin",
};

http
  .createServer((req, res) => {
    const p = new URL(req.url, "http://x").pathname;
    if (p === "/health") return res.writeHead(200).end("ok");
    if (p === "/" || p === "/index.html") return res.writeHead(200, headers).end(html);
    res.writeHead(404).end("Not found");
  })
  .listen(process.env.PORT || 3000, "0.0.0.0");
