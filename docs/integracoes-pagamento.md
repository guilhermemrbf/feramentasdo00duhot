# Integrações de pagamento

Branch local `feat/homologacao-gateways`. Sem alteração no Supabase de produção. A SyncPay aparece primeiro com o selo Recomendada, inclusive conectada. O selo é uma escolha comercial. As integrações manuais existentes com SyncPay, OmegaPay e Wiinpay continuam usando o fluxo de URL secreta. Não foram revalidadas com os fornecedores.

## Catálogo e evidência técnica

Cinco integrações em teste local. As três primeiras linhas compartilham o contrato Pix assinado. TriboPay e AtomoPay usam consulta autenticada. As outras 16 não aceitam vendas pelo receptor novo. Campos ausentes de API, assinatura, eventos, retentativas e sandbox permanecem sem confirmação. O administrador pode salvar uma referência HTTPS para análise sem ativar o fornecedor. Não havia logotipos próprios dos novos gateways no projeto.

| Gateway | Documentação e condição para ativação |
| --- | --- |
| [Atenas Pay](https://atenaspay.com.br/docs/webhook-payment) | Base https://atenaspay.com.br · Pix assinado em validação local |
| [TichuPay](https://tichupay.com/docs/webhook-payment) | Base https://tichupay.com · Pix assinado em validação local |
| [GothamPay](https://gothampay.com.br/docs/webhook-payment) | Base https://gothampay.com.br · Pix assinado em validação local |
| [PushinPay](https://app.theneo.io/pushinpay/pix/pix/criar-pix) | webhook_url, três tentativas e cabeçalho personalizado no painel. [Consulta Pix](https://app.theneo.io/pushinpay/pix/pix/consultar-pix) com Bearer e intervalo mínimo de um minuto. A resposta de criação não comprova o corpo do webhook. Faltam payload de estorno e validação completa do aviso. |
| [TriboPay](https://docs.tribopay.com.br/) | Base https://api.tribopay.com.br/api/public/v1 · consulta Pix em validação local. |
| [AtomoPay](https://docs.atomopay.com.br/) | Base https://api.atomopay.com.br/api/public/v1 · consulta Pix em validação local. O resumo também cita /api. A implementação segue a base versionada do gerador de exemplos. |
| AtomoPay v2 | Exige documentação independente. |
| [HooPay](https://api.hoopay.com.br/docs/spec) | A especificação 0.22.0 e a [outra referência](https://api.pay.hoopay.com.br/docs/) 0.2.0 não confirmaram o contrato de callbacks assinados. A segunda descreve /charge. |
| [Paradise](https://www.paradise-pay.com/api-documentation) | Identidade a confirmar antes de escolher entre ipn_url e postback_url. |
| [VPay](https://vpaygateway.com.br/) | O site oferece solicitação de documentação. O exemplo de emissão Pix não especifica o contrato de retorno. |
| [AmploPay](https://amplopay.com.br/) | Falta contrato técnico dos webhooks. |
| MonkPay | Documentação oficial não confirmada. |
| Nexus Wallet | Identidade e documentação não confirmadas. |
| [FinxPay](https://finxpay.app/developers) | Identidade e documentação não confirmadas. |
| ClavePay | Documentação oficial não confirmada. |
| [Oasyfy](https://oasyfy.com/) | Contrato oficial de eventos não confirmado. |
| [VizzionPay](https://vizzionpay.com.br/) | Documentação oficial não confirmada. |
| [SigiloPay](https://www.sigilopay.com/) | Contrato de notificação autenticada não confirmado. |
| [ONIX](https://onixpayments.com.br/) | Identidade e documentação não confirmadas. |
| [Marcha](https://www.somosmarcha.com.br/) | Contrato de notificação autenticada não confirmado. |
| Cifra | Identidade e documentação não confirmadas. |

## Consulta autenticada da TriboPay e da AtomoPay

Os portais oficiais descrevem Consultar Transação em Transações. Para cada fornecedor, cadastrar um token exclusivo da conta no ambiente isolado, copiar a URL gerada e configurar postback_url ao criar a cobrança. O postback de exemplo informa transaction_hash, status, amount, payment_method e paid_at. O servidor consulta GET /transactions/{hash} com api_token na query apenas no host fixo da plataforma. É indispensável ocultar queries em telemetria, proxies e logs externos. Redirecionamentos são recusados. Não há polling.

O corpo do aviso não autentica a venda. A API precisa retornar success, data.hash correspondente, mesmo valor inteiro em centavos e método pix. O status usado é o da consulta. São aceitos pending, canceled, paid e refunded. Em paid e refunded é obrigatório paid_at válido. Uma cobrança com produto único pode registrar cart[0].product_hash. Dados pessoais da resposta são descartados. O vínculo com a campanha depende do hash da transação registrado no checkout da mesma conexão. Uma divergência interrompe a conversão.

O reembolso integral de uma venda já registrada gera uma reversão. Se vier primeiro, não gera receita nem débito avulso. Sem horário oficial do estorno, refunded_at fica vazio e a reversão usa a hora do recebimento. Sem confirmação de devolução parcial, o sistema recusa valores divergentes. Consulta indisponível retorna 503 antes da gravação e depende de reentrega. A política de retentativas desses dois fornecedores precisa de confirmação. O limite local de 120 entregas por minuto não substitui os limites de cada API.

## Configuração para homologação

1. Em banco isolado com as migrations do projeto, aplicar `supabase/migrations/20261212183044integracoes_pagamento.sql`. Em seguida aplicar 20261212230500consultas_pagamento.sql, também em supabase/migrations. O conjunto amplia o check de provedores e adiciona seis tabelas com RLS e quatro funções exclusivas do backend. Não executar contra produção nesta etapa.
2. Somente no servidor isolado, habilitar PAYMENT_GATEWAY_PILOT=true. Sem essa configuração os cinco adaptadores ficam fechados. Usar as variáveis já existentes `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` e `APP_BASE_URL` com origem HTTPS. Adicionar `PAYMENT_ENCRYPTION_KEY` com 32 bytes aleatórios codificados em 64 caracteres hexadecimais. Manter em cofre. Trocar essa chave exige recifrar os dados. Cada conexão usa segredo de assinatura distinto, renovável na interface.
3. Para as três integrações assinadas, em Integrações de pagamento, escolher o fornecedor, cadastrar nome e segredo de webhook exclusivo de 16 a 512 caracteres e copiar a URL de Gerenciar. No painel do fornecedor, em Integrações → Webhooks, configurar a mesma chave e a URL HTTPS para payment.confirmed. Conferir o fluxo de emissão do segredo em cada painel antes de liberar. A API de saída usa x-api-key e não é chamada pelo receptor.
4. Enviar um evento assinado pelo fornecedor, conferir Verificar recebimento e o histórico. A consulta mostra o último evento autêntico armazenado. Confirmar horário e identificador da nova venda. Desconectar interrompe novas entregas. A renovação invalida a chave anterior imediatamente.

## Processamento e limites do fluxo assinado

- POST /api/vendas/webhook/p_{uuid} aceita JSON até 128 KiB. X-Webhook-Signature contém t e v1. HMAC-SHA256 cobre timestamp, ponto e bytes originais. Tolerância local de 300 segundos. Até 120 requisições por minuto por conexão. Os três contratos acima descrevem até oito tentativas para falha de rede ou 5xx e interrupção em 4xx. Saturação e indisponibilidade retornam 503.
- Somente payment.confirmed com status paid em reais gera venda. transaction_id identifica a cobrança, external_id é opcional, amount e net_amount são convertidos de reais para centavos e paid_at registra o horário. cashout.success e cashout.failed não geram venda. refund.completed e eventos sem mapeamento ficam em revisão. Cancelamento, devolução parcial, estorno e chargeback ainda não ajustam o total automaticamente.
- A fila persiste antes da conversão. Duplicatas incrementam entregas. O processamento usa transação e bloqueio de linha. Uma falha fica disponível para nova tentativa manual ou reentrega do provedor. O histórico da interface limita a consulta aos 20 últimos eventos e cinco registros recentes. Não há worker autônomo de reprocessamento nem descarte automático dos corpos cifrados.
- A atribuição consulta sales_tracking_orders na mesma conexão, priorizando pedido externo e depois transação. Sem vínculo, a venda fica sem atribuição. O motor atual cruza origem, mídia, campanha e IDs de campanha e anúncio. Não há novos coletores de identificadores de navegador, produto ou sessão. Uma colisão de pedido na chave existente de usuário e provedor vai para falha em vez de somar outra venda.

## Validação reproduzível

- `npm.cmd test` inclui as fixtures de assinatura, integridade dos bytes, data, esquema, limites, criptografia e repetição.
- `node --experimental-strip-types tests/payment-gateways-db.mjs` usa @electric-sql/pglite instalado em diretório temporário indicado por INTELLIGENCE_PG_TEST_DEPS. Aplica as migrations de vendas, atribuição e pagamentos em memória. Simula autenticação local com dois usuários e testa permissões, vínculo, entrega repetida, ordem, falha forçada, recuperação e rotação nas cinco integrações.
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

Alterações da segunda etapa incluem src/lib/payment-lookup.server.ts, tests/payment-lookup.test.mjs e supabase/migrations/20261212230500consultas_pagamento.sql. O catálogo publicado e o dashboard foram preservados na base da branch. Nenhum endpoint novo depende de alteração no OAuth ou no login.

## Resultados locais

334 testes passaram sem falha ou salto. A verificação TypeScript e a compilação Vite/Nitro passaram. O teste isolado de banco passou para os cinco adaptadores. Uma renderização React local com dados de teste confirmou 24 cartões e um único selo Recomendada na SyncPay, em primeiro lugar. Foram verificados filtros e busca com o piloto ligado e desligado. Os serviços de sessão e consulta foram substituídos por fixtures nessa verificação de apresentação.
