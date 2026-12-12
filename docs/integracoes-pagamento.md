# Integrações de pagamento

Branch local `feat/central-gateways`. Sem alteração no Supabase de produção. A SyncPay aparece primeiro com o selo Recomendada, inclusive conectada. O selo é uma escolha comercial. As integrações manuais existentes com SyncPay, OmegaPay e Wiinpay continuam usando o fluxo de URL secreta. Não foram revalidadas com os fornecedores.

## Catálogo e evidência técnica

As três primeiras linhas compartilham o contrato Pix descrito abaixo. Nos demais casos, os campos de API, assinatura, eventos, novas tentativas e sandbox sem confirmação ficam em aberto. Nenhum deles aceita vendas pelo receptor novo. O administrador pode salvar uma referência HTTPS para análise sem ativar o fornecedor. Não havia logotipos próprios dos novos gateways no projeto.

| Gateway | Documentação e condição para ativação |
| --- | --- |
| [Atenas Pay](https://atenaspay.com.br/docs/webhook-payment) | Base https://atenaspay.com.br · Pix assinado em validação local |
| [TichuPay](https://tichupay.com/docs/webhook-payment) | Base https://tichupay.com · Pix assinado em validação local |
| [GothamPay](https://gothampay.com.br/docs/webhook-payment) | Base https://gothampay.com.br · Pix assinado em validação local |
| [PushinPay](https://app.theneo.io/pushinpay/pix/pix/criar-pix) | Confirmar autenticação de retorno, status e estorno. O token da API de criação não prova a origem do evento. |
| [TriboPay](https://docs.tribopay.com.br/) | API com token, postback_url, transaction_hash, status, amount em centavos, payment_method e paid_at. Falta validação da origem e transições. |
| [AtomoPay](https://docs.atomopay.com.br/) | Token, referências /api/public/v1 e /api em api.atomopay.com.br. Mesmo conjunto de campos no exemplo de postback. Falta confirmar versão e validação da origem. |
| AtomoPay v2 | Exige documentação independente. |
| [HooPay](https://api.hoopay.com.br/docs/spec) | A especificação e a [outra referência](https://api.pay.hoopay.com.br/docs/) não confirmaram o contrato de callbacks assinados. |
| [Paradise](https://www.paradise-pay.com/api-documentation) | Identidade a confirmar antes de escolher entre ipn_url e postback_url. |
| [VPay](https://vpaygateway.com.br/) | Falta referência completa de eventos. |
| [AmploPay](https://amplopay.com.br/) | Falta contrato técnico dos webhooks. |
| MonkPay | Documentação oficial não confirmada. |
| Nexus Wallet | Identidade e documentação não confirmadas. |
| FinxPay | Identidade e documentação não confirmadas. |
| ClavePay | Documentação oficial não confirmada. |
| Oasyfy | Contrato oficial de eventos não confirmado. |
| VizzionPay | Documentação oficial não confirmada. |
| SigiloPay | Contrato de notificação autenticada não confirmado. |
| ONIX | Identidade e documentação não confirmadas. |
| Marcha | Contrato de notificação autenticada não confirmado. |
| Cifra | Identidade e documentação não confirmadas. |

## Configuração para homologação

1. Em banco isolado com as migrations do projeto, aplicar `supabase/migrations/20261212183044integracoes_pagamento.sql`. Amplia o check de provedores e adiciona seis tabelas com RLS e quatro funções exclusivas do backend. Não executar contra produção nesta etapa.
2. No servidor, usar as variáveis já existentes `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` e `APP_BASE_URL` com origem HTTPS. Adicionar `PAYMENT_ENCRYPTION_KEY` com 32 bytes aleatórios codificados em 64 caracteres hexadecimais. Manter em cofre. Trocar essa chave exige recifrar os dados. Cada conexão usa segredo de assinatura distinto, renovável na interface.
3. Em Integrações de pagamento, escolher o fornecedor, cadastrar nome e segredo de webhook exclusivo de 16 a 512 caracteres e copiar a URL de Gerenciar. No painel do fornecedor, em Integrações → Webhooks, configurar a mesma chave e a URL HTTPS para payment.confirmed. Conferir o fluxo de emissão do segredo em cada painel antes de liberar. A API de saída usa x-api-key e não é chamada pelo receptor.
4. Enviar um evento assinado pelo fornecedor, conferir Verificar recebimento e o histórico. A consulta mostra o último evento autêntico armazenado. Confirmar horário e identificador da nova venda. Desconectar interrompe novas entregas. A renovação invalida a chave anterior imediatamente.

## Processamento e limites

- POST /api/vendas/webhook/p_{uuid} aceita JSON até 128 KiB. X-Webhook-Signature contém t e v1. HMAC-SHA256 cobre timestamp, ponto e bytes originais. Tolerância local de 300 segundos. Até 120 requisições por minuto por conexão. Os três contratos acima descrevem até oito tentativas para falha de rede ou 5xx e interrupção em 4xx. Saturação e indisponibilidade retornam 503.
- Somente payment.confirmed com status paid em reais gera venda. transaction_id identifica a cobrança, external_id é opcional, amount e net_amount são convertidos de reais para centavos e paid_at registra o horário. cashout.success e cashout.failed não geram venda. refund.completed e eventos sem mapeamento ficam em revisão. Cancelamento, devolução parcial, estorno e chargeback ainda não ajustam o total automaticamente.
- A fila persiste antes da conversão. Duplicatas incrementam entregas. O processamento usa transação e bloqueio de linha. Uma falha fica disponível para nova tentativa manual ou reentrega do provedor. O histórico da interface limita a consulta aos 20 últimos eventos e cinco registros recentes. Não há worker autônomo de reprocessamento nem descarte automático dos corpos cifrados.
- A atribuição consulta sales_tracking_orders na mesma conexão, priorizando pedido externo e depois transação. Sem vínculo, a venda fica sem atribuição. O motor atual cruza origem, mídia, campanha e IDs de campanha e anúncio. Não há novos coletores de identificadores de navegador, produto ou sessão. Uma colisão de pedido na chave existente de usuário e provedor vai para falha em vez de somar outra venda.

## Validação reproduzível

- `npm.cmd test` inclui as fixtures de assinatura, integridade dos bytes, data, esquema, limites, criptografia e repetição.
- `node --experimental-strip-types tests/payment-gateways-db.mjs` usa @electric-sql/pglite instalado em diretório temporário indicado por INTELLIGENCE_PG_TEST_DEPS. Aplica as migrations de vendas, atribuição e pagamentos em memória. Simula autenticação local com dois usuários e testa permissões, vínculo, entrega repetida, ordem, falha forçada, recuperação e rotação nos três provedores.
- `node node_modules/typescript/bin/tsc --noEmit` e `node node_modules/vite/bin/vite.js build --logLevel error` validam tipos e compilação.
- Sem credenciais reais, painéis externos, transações reais ou homologação de ponta a ponta em Supabase hospedado. Antes de publicar, validar as permissões reais e o fluxo no navegador, conferir a retenção de dados e obter os contratos faltantes.

## Arquivos da entrega

Criados

- `docs/integracoes-pagamento.md`
- `src/components/sales/PaymentCatalog.tsx`
- `src/lib/api/payments.functions.ts`
- `src/lib/payment-adapters.server.ts`
- `src/lib/payment-gateways.ts`
- `src/lib/payment-receiver.server.ts`
- `src/lib/payment-store.server.ts`
- `supabase/migrations/20261212183044integracoes_pagamento.sql`
- `tests/payment-gateways-db.mjs`
- `tests/payment-gateways.test.mjs`

Modificados

- `src/components/AppShell.tsx`
- `src/components/sales/SalesConnections.tsx`
- `src/lib/sales-events.ts`
- `src/routes/api.vendas.webhook.$connection.ts`
- `src/routes/vendas.integracoes.tsx`

## Resultados locais

332 testes passaram sem falha ou salto. A verificação TypeScript e a compilação Vite/Nitro passaram. O teste isolado de banco passou para os três adaptadores. Uma renderização React local com dados de teste confirmou 24 cartões e um único selo Recomendada na SyncPay, em primeiro lugar, tanto ativa quanto inativa. Os serviços de sessão e consulta foram substituídos por fixtures nessa verificação de apresentação.
