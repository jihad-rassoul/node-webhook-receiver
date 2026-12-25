// Recebedor de webhooks em Node puro (zero dependências).
//
// Garantias que um receptor de webhook precisa dar em produção:
//  1. Autenticidade  — assinatura HMAC-SHA256 conferida em tempo constante.
//  2. Idempotência   — o mesmo evento entregue 2x (retry do emissor) é
//                      processado 1x; a marca de "processado" só é gravada
//                      DEPOIS do sucesso, para um erro não bloquear o retry.
//  3. Resposta rápida e previsível — códigos HTTP corretos por tipo de erro.
//  4. Observabilidade — log estruturado em JSON com request-id por requisição.
"use strict";
const http = require("node:http");
const crypto = require("node:crypto");

const LIMITE_CORPO_BYTES = 64 * 1024; // payload de webhook é pequeno; acima disso é abuso/erro
const MAX_EVENTOS_LEMBRADOS = 10_000; // teto da memória de idempotência (ver README: trade-off)

function log(nivel, msg, campos = {}) {
  process.stdout.write(JSON.stringify({ ts: new Date().toISOString(), nivel, msg, ...campos }) + "\n");
}

function assinaturaValida(corpo, assinatura, segredo) {
  const esperada = crypto.createHmac("sha256", segredo).update(corpo).digest("hex");
  const a = Buffer.from(esperada);
  const b = Buffer.from(assinatura || "");
  // timingSafeEqual exige mesmo tamanho; o check de tamanho vaza só o
  // comprimento esperado, que é público (hex de SHA-256 = 64 chars).
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function processarEvento(evento) {
  // Ponto de extensão: aqui entraria a regra real (atualizar pedido,
  // publicar numa fila, avisar outro sistema). Lançar exceção aqui faz o
  // receptor responder 500 SEM marcar o evento — o emissor pode reenviar.
  log("info", "evento processado", { evento_id: evento.id, tipo: evento.tipo });
}

function criarServidor({ segredo, processar = processarEvento } = {}) {
  if (!segredo) throw new Error("segredo do webhook é obrigatório (WEBHOOK_SECRET)");
  const processados = new Set();

  function lembrar(id) {
    processados.add(id);
    if (processados.size > MAX_EVENTOS_LEMBRADOS) {
      // Set preserva ordem de inserção: remove o mais antigo.
      processados.delete(processados.values().next().value);
    }
  }

  return http.createServer((req, res) => {
    const requestId = req.headers["x-request-id"] || crypto.randomUUID();
    const responder = (status, corpo) => {
      res.writeHead(status, { "Content-Type": "application/json", "x-request-id": requestId });
      res.end(JSON.stringify(corpo));
    };

    if (req.method === "GET" && req.url === "/health") {
      return responder(200, { status: "ok" });
    }
    if (req.method !== "POST" || req.url !== "/webhook") {
      return responder(404, { erro: "rota nao encontrada" });
    }

    const partes = [];
    let tamanho = 0;
    let acimaDoLimite = false;
    req.on("data", (parte) => {
      tamanho += parte.length;
      if (tamanho > LIMITE_CORPO_BYTES) {
        // Não guarda mais nada, mas continua drenando: responder 413 e
        // destruir a conexão com o cliente ainda enviando pode virar
        // ECONNRESET no cliente (foi o que quebrou o CI no Node 20),
        // e ele nunca vê o 413. Drenar até o fim garante a resposta.
        if (!acimaDoLimite) {
          acimaDoLimite = true;
          partes.length = 0;
          log("warn", "payload acima do limite", { request_id: requestId, tamanho });
        }
        return;
      }
      partes.push(parte);
    });
    req.on("end", () => {
      if (acimaDoLimite) {
        return responder(413, { erro: "payload muito grande" });
      }
      const corpo = Buffer.concat(partes).toString("utf8");

      if (!assinaturaValida(corpo, req.headers["x-assinatura"], segredo)) {
        log("warn", "assinatura invalida", { request_id: requestId });
        return responder(401, { erro: "assinatura invalida" });
      }
      let evento;
      try {
        evento = JSON.parse(corpo);
      } catch {
        return responder(400, { erro: "json invalido" });
      }
      if (!evento.id || !evento.tipo) {
        return responder(400, { erro: "id e tipo sao obrigatorios" });
      }
      if (processados.has(evento.id)) {
        log("info", "evento duplicado ignorado", { request_id: requestId, evento_id: evento.id });
        return responder(200, { ok: true, duplicado: true });
      }
      try {
        processar(evento);
      } catch (erro) {
        // Não marca como processado: o retry do emissor tem que funcionar.
        log("error", "falha ao processar evento", { request_id: requestId, evento_id: evento.id, erro: String(erro) });
        return responder(500, { erro: "falha interna ao processar" });
      }
      lembrar(evento.id);
      return responder(200, { ok: true });
    });
  });
}

if (require.main === module) {
  const segredo = process.env.WEBHOOK_SECRET;
  if (!segredo) {
    console.error("Defina WEBHOOK_SECRET antes de subir (nunca use segredo fixo no código).");
    process.exit(1);
  }
  const porta = Number(process.env.PORT || 3000);
  const servidor = criarServidor({ segredo });
  servidor.listen(porta, () => log("info", "webhook receiver ouvindo", { porta }));
  // Shutdown gracioso: para de aceitar e deixa as requisições em andamento terminar.
  for (const sinal of ["SIGTERM", "SIGINT"]) {
    process.on(sinal, () => servidor.close(() => process.exit(0)));
  }
}

module.exports = { criarServidor, assinaturaValida, LIMITE_CORPO_BYTES };
