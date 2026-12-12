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

// Enquiry mail settings (secrets and addresses come from environment variables)
const API_KEY = process.env.RESEND_API_KEY || "";
const MAIL_TO = process.env.ENQUIRY_TO || "arun.r.office@gmail.com";
const MAIL_FROM = process.env.ENQUIRY_FROM || "DRANITY Website <enquiries@dranity.com>";
const API_URL = process.env.RESEND_API_URL || "https://api.resend.com/emails";

const hits = new Map(); // ip -> [timestamps]; max 5 enquiries per hour per visitor
function limited(ip) {
  const now = Date.now(), win = 3600e3;
  const list = (hits.get(ip) || []).filter((t) => now - t < win);
  if (list.length >= 5) { hits.set(ip, list); return true; }
  list.push(now); hits.set(ip, list);
  return false;
}
setInterval(() => { const n = Date.now(); for (const [k, v] of hits) if (!v.some((t) => n - t < 3600e3)) hits.delete(k); }, 600e3).unref();

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const oneLine = (s) => String(s).replace(/[\r\n\t]+/g, " ").trim();
const json = (res, code, obj) => res.writeHead(code, { "content-type": "application/json", "cache-control": "no-store" }).end(JSON.stringify(obj));

function readBody(req, max = 10240) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on("data", (c) => { size += c.length; if (size > max) { reject(new Error("too large")); req.destroy(); } else chunks.push(c); });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

async function enquiry(req, res) {
  let data;
  try { data = JSON.parse(await readBody(req)); } catch { return json(res, 400, { ok: false, error: "Invalid request." }); }
  if (data.website) return json(res, 200, { ok: true }); // honeypot: bots fill this hidden field; pretend success
  const name = oneLine(data.name || ""), email = oneLine(data.email || ""), message = String(data.message || "").trim();
  if (!name || name.length > 100) return json(res, 400, { ok: false, error: "Please enter your name." });
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 200) return json(res, 400, { ok: false, error: "Please enter a valid email address." });
  if (!message || message.length > 4000) return json(res, 400, { ok: false, error: "Please describe your challenge (up to 4000 characters)." });
  const ip = String(req.headers["x-forwarded-for"] || req.socket.remoteAddress || "").split(",")[0].trim();
  if (limited(ip)) return json(res, 429, { ok: false, error: "Too many enquiries from your connection. Please try again later." });
  if (!API_KEY) { console.error("enquiry: RESEND_API_KEY is not set"); return json(res, 503, { ok: false, error: "Enquiries are temporarily unavailable. Please try again later." }); }

  const payload = {
    from: MAIL_FROM,
    to: [MAIL_TO],
    reply_to: email,
    subject: `New DRANITY enquiry from ${name}`.slice(0, 150),
    text: `Name: ${name}\nEmail: ${email}\n\n${message}\n\n-- Sent from dranity.com`,
    html: `<p><b>Name:</b> ${esc(name)}<br><b>Email:</b> ${esc(email)}</p><p style="white-space:pre-wrap">${esc(message)}</p><hr><p style="color:#888">Sent from dranity.com</p>`,
  };
  try {
    const r = await fetch(API_URL, { method: "POST", headers: { authorization: `Bearer ${API_KEY}`, "content-type": "application/json" }, body: JSON.stringify(payload), signal: AbortSignal.timeout(10000) });
    if (!r.ok) { console.error("enquiry: mail provider returned", r.status, (await r.text()).slice(0, 300)); return json(res, 502, { ok: false, error: "We couldn't send your enquiry just now. Please try again shortly." }); }
    console.log("enquiry: sent for", email);
    return json(res, 200, { ok: true });
  } catch (e) {
    console.error("enquiry: send failed:", e.message);
    return json(res, 502, { ok: false, error: "We couldn't send your enquiry just now. Please try again shortly." });
  }
}

http
  .createServer((req, res) => {
    const p = new URL(req.url, "http://x").pathname;
    if (p === "/health") return res.writeHead(200).end("ok");
    if (p === "/api/enquiry") {
      if (req.method !== "POST") return res.writeHead(405, { allow: "POST" }).end();
      return enquiry(req, res);
    }
    if (p === "/" || p === "/index.html") return res.writeHead(200, headers).end(html);
    res.writeHead(404).end("Not found");
  })
  .listen(process.env.PORT || 3000, "0.0.0.0");
