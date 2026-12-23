# Recebedor de Webhooks (Node.js)

> Projeto de portfólio/demonstração, inspirado em padrões reais de integração. Sem dados de cliente.

## Problema
Sistemas avisam eventos por webhook (pagamento aprovado, pedido atualizado). Quem recebe precisa garantir três coisas: o aviso é autêntico, não processar duas vezes e responder rápido.

## Funcionalidades
- Validação de assinatura **HMAC-SHA256** com comparação segura (`timingSafeEqual`)
- **Idempotência**: evento repetido é reconhecido e ignorado
- Validação de payload e respostas HTTP corretas (200/400/401/404)
- Endpoint `/health` para monitoramento
- Zero dependências — só a biblioteca padrão do Node

## Como rodar
```bash
WEBHOOK_SECRET=meu-segredo node server.js   # sobe na porta 3000
node test.js                                # testes de integração
```

## Tecnologias
Node.js · HTTP nativo · crypto/HMAC · testes de integração com fetch

## Estrutura
- `server.js` — servidor e regras de validação
- `test.js` — testes chamando o servidor de verdade

## O que demonstra
O coração do trabalho de integração: segurança de webhook, idempotência e contrato de API — exatamente o que sistemas reais exigem.
