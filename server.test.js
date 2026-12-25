"use strict";
const { test, before, after } = require("node:test");
const assert = require("node:assert");
const crypto = require("node:crypto");
const { criarServidor } = require("./server.js");

const SEGREDO = "segredo-de-teste";
const assinar = (corpo) => crypto.createHmac("sha256", SEGREDO).update(corpo).digest("hex");

let servidor, base, processados;
before(async () => {
  processados = [];
  servidor = criarServidor({ segredo: SEGREDO, processar: (e) => {
    if (e.tipo === "explode") throw new Error("falha simulada");
    processados.push(e.id);
  }});
  await new Promise((r) => servidor.listen(0, r));
  base = `http://localhost:${servidor.address().port}`;
});
after(async () => {
  // fetch mantém sockets keep-alive abertos; sem fechar as conexões o
  // processo de teste pode ficar pendurado esperando o servidor encerrar.
  servidor.closeAllConnections();
  await new Promise((r) => servidor.close(r));
});

const enviar = (corpo, assinatura = assinar(corpo)) =>
  fetch(base + "/webhook", { method: "POST", headers: { "Content-Type": "application/json", "x-assinatura": assinatura }, body: corpo });

test("health check responde 200", async () => {
  assert.strictEqual((await fetch(base + "/health")).status, 200);
});

test("evento válido é processado uma vez", async () => {
  const corpo = JSON.stringify({ id: "evt_1", tipo: "pedido.aprovado" });
  assert.strictEqual((await enviar(corpo)).status, 200);
  assert.deepStrictEqual(processados, ["evt_1"]);
});

test("reentrega do mesmo evento é idempotente", async () => {
  const corpo = JSON.stringify({ id: "evt_1", tipo: "pedido.aprovado" });
  const r = await enviar(corpo);
  assert.strictEqual(r.status, 200);
  assert.strictEqual((await r.json()).duplicado, true);
  assert.deepStrictEqual(processados, ["evt_1"]); // não processou de novo
});

test("assinatura inválida é recusada com 401", async () => {
  const corpo = JSON.stringify({ id: "evt_2", tipo: "pedido.aprovado" });
  assert.strictEqual((await enviar(corpo, "errada")).status, 401);
});

test("JSON inválido e payload sem id/tipo dão 400", async () => {
  assert.strictEqual((await enviar("nao-e-json")).status, 400);
  assert.strictEqual((await enviar(JSON.stringify({ tipo: "x" }))).status, 400);
});

test("erro no processamento dá 500 e NÃO bloqueia o retry", async () => {
  const corpo = JSON.stringify({ id: "evt_3", tipo: "explode" });
  assert.strictEqual((await enviar(corpo)).status, 500);
  // mesmo id, agora com tipo que funciona: tem que processar
  const retry = JSON.stringify({ id: "evt_3", tipo: "pedido.aprovado" });
  assert.strictEqual((await enviar(retry)).status, 200);
  assert.ok(processados.includes("evt_3"));
});

test("payload acima do limite dá 413", async () => {
  const corpo = JSON.stringify({ id: "evt_4", tipo: "x", dados: "a".repeat(70 * 1024) });
  assert.strictEqual((await enviar(corpo)).status, 413);
});

test("rota desconhecida dá 404", async () => {
  assert.strictEqual((await fetch(base + "/nada")).status, 404);
});
