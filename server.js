// Recebedor de webhooks em Node puro (sem dependências).
// Valida assinatura HMAC, evita processar o mesmo evento duas vezes
// (idempotência) e responde rápido — padrão de integração real.
"use strict";
const http = require("node:http");
const crypto = require("node:crypto");

const SEGREDO = process.env.WEBHOOK_SECRET || "segredo-de-exemplo";
const eventosProcessados = new Set();

function assinaturaValida(corpo, assinatura) {
  const esperada = crypto.createHmac("sha256", SEGREDO).update(corpo).digest("hex");
  const a = Buffer.from(esperada), b = Buffer.from(assinatura || "");
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function processarEvento(evento) {
  // Aqui entraria a regra real (atualizar pedido, avisar outro sistema...).
  console.log(`[webhook] ${evento.tipo} id=${evento.id}`);
  return { ok: true };
}

const servidor = http.createServer((req, res) => {
  if (req.method === "GET" && req.url === "/health") {
    res.writeHead(200, { "Content-Type": "application/json" });
    return res.end(JSON.stringify({ status: "ok" }));
  }
  if (req.method !== "POST" || req.url !== "/webhook") {
    res.writeHead(404); return res.end("not found");
  }
  let corpo = "";
  req.on("data", parte => { corpo += parte; });
  req.on("end", () => {
    if (!assinaturaValida(corpo, req.headers["x-assinatura"])) {
      res.writeHead(401, { "Content-Type": "application/json" });
      return res.end(JSON.stringify({ erro: "assinatura invalida" }));
    }
    let evento;
    try { evento = JSON.parse(corpo); }
    catch { res.writeHead(400); return res.end(JSON.stringify({ erro: "json invalido" })); }
    if (!evento.id || !evento.tipo) {
      res.writeHead(400); return res.end(JSON.stringify({ erro: "id e tipo obrigatorios" }));
    }
    if (eventosProcessados.has(evento.id)) {
      res.writeHead(200, { "Content-Type": "application/json" });
      return res.end(JSON.stringify({ ok: true, duplicado: true }));
    }
    eventosProcessados.add(evento.id);
    processarEvento(evento);
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ ok: true }));
  });
});

if (require.main === module) {
  const porta = process.env.PORT || 3000;
  servidor.listen(porta, () => console.log(`Webhook receiver em http://localhost:${porta}`));
}
module.exports = { servidor, assinaturaValida };
