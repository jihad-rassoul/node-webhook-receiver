# Recebedor de Webhooks (Node.js)

[![CI](https://github.com/jihad-rassoul/node-webhook-receiver/actions/workflows/ci.yml/badge.svg)](https://github.com/jihad-rassoul/node-webhook-receiver/actions/workflows/ci.yml)

> Projeto de portfólio/demonstração, inspirado em padrões reais de integração. Sem dados de cliente, zero dependências.

## Problema
Sistemas avisam eventos por webhook (pagamento aprovado, pedido atualizado). O emissor **reenvia** quando não recebe 200 — então quem recebe precisa garantir: o aviso é autêntico, o mesmo evento não é processado duas vezes, e uma falha interna não pode "engolir" o evento.

## Arquitetura

```mermaid
sequenceDiagram
    participant E as Emissor
    participant R as Receiver (este projeto)
    participant P as Processador (regra/fila)
    E->>R: POST /webhook + x-assinatura (HMAC-SHA256)
    R->>R: tamanho ≤ 64 KB? senão 413
    R->>R: assinatura confere? senão 401
    R->>R: JSON válido com id+tipo? senão 400
    R->>R: id já processado? responde 200 {duplicado:true}
    R->>P: processar(evento)
    alt sucesso
        R->>R: marca id como processado
        R-->>E: 200 {ok:true}
    else exceção
        R-->>E: 500 (sem marcar — retry do emissor funciona)
    end
```

## Decisões técnicas e trade-offs

| Decisão | Por quê | Trade-off |
|---|---|---|
| HMAC-SHA256 + `timingSafeEqual` | Autenticidade sem vazar a assinatura por timing | Emissor precisa assinar o corpo cru, byte a byte |
| Idempotência por `id` do evento, marcada **depois** do sucesso | Retry após erro interno tem que reprocessar; retry após sucesso, não | Se o processo cair entre processar e marcar, reprocessa — por isso a regra real também deve ser idempotente |
| Memória de ids em `Set` com teto de 10 mil (remove o mais antigo) | Simples, sem infra, para demonstração | Não sobrevive a restart nem escala entre instâncias. Em produção: tabela com chave única (`INSERT ... ON CONFLICT DO NOTHING`) ou Redis com TTL |
| Limite de corpo de 64 KB (413) | Payload de webhook é pequeno; corta abuso/DoS básico | Eventos legítimos gigantes precisariam de limite maior ou busca do recurso via API |
| Log estruturado JSON com `request-id` | Dá para filtrar/correlacionar em qualquer coletor de logs | Mais verboso que `console.log` solto |
| Zero dependências (só `node:http`/`node:crypto`) | Superfície de ataque e manutenção mínimas; o padrão fica visível | Sem framework, roteamento/validação são manuais — aceitável neste tamanho |
| Segredo só por variável de ambiente, sem fallback | Segredo fixo no código vaza no Git | Exige configurar o ambiente antes de subir |

## Como rodar
```bash
WEBHOOK_SECRET=um-segredo-forte node server.js   # sobe na porta 3000 (PORT p/ trocar)
npm test                                          # 8 testes de integração (node:test)
```

Exemplo de envio assinado:
```bash
CORPO='{"id":"evt_1","tipo":"pedido.aprovado"}'
ASSINATURA=$(printf %s "$CORPO" | openssl dgst -sha256 -hmac "um-segredo-forte" | awk '{print $2}')
curl -X POST localhost:3000/webhook -H "Content-Type: application/json" \
     -H "x-assinatura: $ASSINATURA" -d "$CORPO"
```

## Testes
`server.test.js` sobe o servidor de verdade numa porta livre e cobre: health, evento válido, reentrega idempotente, assinatura inválida (401), JSON/payload inválido (400), erro de processamento (500) sem bloquear retry, payload grande (413) e rota desconhecida (404). CI roda em Node 20 e 22 a cada push.

## Estrutura
- `server.js` — fábrica `criarServidor({segredo, processar})` (injeção p/ teste), validação, idempotência, logs, shutdown gracioso
- `server.test.js` — testes de integração com `node:test` + `fetch`
- `.github/workflows/ci.yml` — CI
