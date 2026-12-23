// Testes de integração: sobe o servidor numa porta livre e chama de verdade.
"use strict";
const assert = require("node:assert");
const crypto = require("node:crypto");
process.env.WEBHOOK_SECRET = "segredo-de-teste";
const { servidor } = require("./server.js");

function assinar(corpo) {
  return crypto.createHmac("sha256", "segredo-de-teste").update(corpo).digest("hex");
}

servidor.listen(0, async () => {
  const base = `http://localhost:${servidor.address().port}`;
  const corpo = JSON.stringify({ id: "evt_1", tipo: "pedido.aprovado" });
  const enviar = assinatura => fetch(base + "/webhook", {
    method: "POST", headers: { "Content-Type": "application/json", "x-assinatura": assinatura }, body: corpo,
  });

  let r = await enviar(assinar(corpo));
  assert.strictEqual(r.status, 200); console.log("OK - evento valido aceito");

  r = await enviar(assinar(corpo));
  assert.strictEqual((await r.json()).duplicado, true); console.log("OK - duplicado ignorado (idempotencia)");

  r = await enviar("assinatura-errada");
  assert.strictEqual(r.status, 401); console.log("OK - assinatura invalida recusada");

  r = await fetch(base + "/health");
  assert.strictEqual(r.status, 200); console.log("OK - health check");
  servidor.close();
  console.log("Todos os testes passaram.");
});
