const express = require("express");
const http = require("http");
const { WebSocketServer } = require("ws");

const app = express();
app.use(express.static("public"));
const server = http.createServer(app);
const wss = new WebSocketServer({ server });
const rooms = {};
const mm = (l) => (l.startsWith("zh") ? "zh-CN" : l.split("-")[0]);

// Backup translation (free, no key) - used only when the browser can't translate by itself
app.get("/translate", async (req, res) => {
  const q = String(req.query.q || "").slice(0, 500);
  const from = mm(String(req.query.from || "en").slice(0, 8));
  const to = mm(String(req.query.to || "en").slice(0, 8));
  if (from === to) return res.json({ text: q });
  try {
    let url = "https://api.mymemory.translated.net/get?q=" + encodeURIComponent(q) +
      "&langpair=" + encodeURIComponent(from + "|" + to);
    if (process.env.MYMEMORY_EMAIL) url += "&de=" + encodeURIComponent(process.env.MYMEMORY_EMAIL);
    const j = await (await fetch(url)).json();
    const t = (j.responseData && j.responseData.translatedText) || q;
    if (/MYMEMORY WARNING/i.test(t) || j.responseStatus == 429 || j.quotaFinished) return res.json({ text: q, error: "limit" });
    res.json({ text: t });
  } catch (e) { res.json({ text: q, error: "fail" }); }
});

wss.on("connection", (ws) => {
  ws.on("message", (raw) => {
    let m; try { m = JSON.parse(raw); } catch { return; }
    if (m.type === "join") {
      ws.room = String(m.room).slice(0, 40); ws.lang = String(m.lang).slice(0, 8); ws.name = String(m.name || "Guest").slice(0, 30);
      rooms[ws.room] = rooms[ws.room] || new Set();
      if (rooms[ws.room].size >= 2) { ws.send(JSON.stringify({ type: "full" })); return; }
      const other = [...rooms[ws.room]][0];
      rooms[ws.room].add(ws);
      ws.send(JSON.stringify({ type: "joined", count: rooms[ws.room].size, peerLang: other ? other.lang : null }));
      if (other) other.send(JSON.stringify({ type: "peer", name: ws.name, lang: ws.lang }));
    } else if (m.type === "text" && ws.room && rooms[ws.room]) {
      const text = String(m.text).slice(0, 500);
      rooms[ws.room].forEach((c) => c !== ws && c.send(JSON.stringify({ type: "msg", name: ws.name, original: text, from: ws.lang, translated: m.translated ? String(m.translated).slice(0, 1000) : null })));
    }
  });
  ws.on("close", () => {
    if (ws.room && rooms[ws.room]) {
      rooms[ws.room].delete(ws);
      rooms[ws.room].forEach((c) => c.send(JSON.stringify({ type: "left" })));
      if (!rooms[ws.room].size) delete rooms[ws.room];
    }
  });
});
server.listen(process.env.PORT || 3000, () => console.log("Running"));


