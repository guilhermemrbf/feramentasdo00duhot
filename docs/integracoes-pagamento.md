# Gateways

A SyncPay permanece em primeiro lugar como recomendada, junto das conexões manuais existentes OmegaPay e Wiinpay. Seis adaptadores Pix adicionais foram testados com dados de exemplo. Os testes locais não comprovam entrega de uma transação real pelo fornecedor.

## Catálogo e evidência técnica

Os outros 15 fornecedores permanecem em Em breve. A tabela registra as referências encontradas na revisão de 13/12/2026. Campos ausentes de autenticação, eventos, reentrega e sandbox estão sem confirmação. Um administrador pode registrar uma referência HTTPS para revisão. Essa ação não habilita o recebimento.

| Gateway | Documentação e condição para ativação |
| --- | --- |
| [Atenas Pay](https://atenaspay.com.br/docs/webhook-payment) | Base https://atenaspay.com.br · Pix assinado com testes locais |
| [TichuPay](https://tichupay.com/docs/webhook-payment) | Base https://tichupay.com · Pix assinado com testes locais |
| [GothamPay](https://gothampay.com.br/docs/webhook-payment) | Base https://gothampay.com.br · Pix assinado com testes locais |
| [PushinPay](https://app.theneo.io/pushinpay/pix/pix/criar-pix) | webhook_url, três tentativas e cabeçalho personalizado no painel. [Consulta Pix](https://app.theneo.io/pushinpay/pix/pix/consultar-pix) com Bearer e intervalo mínimo de um minuto. A resposta de criação não comprova o corpo do webhook. Faltam payload de estorno e validação completa do aviso. |
| [TriboPay](https://docs.tribopay.com.br/) | Base https://api.tribopay.com.br/api/public/v1 · consulta Pix com testes locais. |
| [AtomoPay](https://docs.atomopay.com.br/) | Base https://api.atomopay.com.br/api/public/v1 · consulta Pix com testes locais. O resumo também cita /api. A implementação segue a base versionada do gerador de exemplos. |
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
| [Marcha](https://docs.somosmarcha.com/webhooks/eventos) | Pix aprovado, assinatura HMAC do corpo original e valores em centavos. |
| Cifra | Identidade e documentação não confirmadas. |

## Consulta autenticada da TriboPay e da AtomoPay

Os portais oficiais descrevem Consultar Transação em Transações. Para cada fornecedor, cadastrar um token exclusivo da conta no formulário da Mousefy, copiar a URL gerada e configurar postback_url ao criar a cobrança. O postback de exemplo informa transaction_hash, status, amount, payment_method e paid_at. O servidor consulta GET /transactions/{hash} com api_token na query apenas no host fixo da plataforma. É indispensável ocultar queries em telemetria, proxies e logs externos. Redirecionamentos são recusados. Não há polling.

O corpo do aviso não autentica a venda. A API precisa retornar success, data.hash correspondente, mesmo valor inteiro em centavos e método pix. O status usado é o da consulta. São aceitos pending, canceled, paid e refunded. Em paid e refunded é obrigatório paid_at válido. Uma cobrança com produto único pode registrar cart[0].product_hash. Dados pessoais da resposta são descartados. O vínculo com a campanha depende do hash da transação registrado no checkout da mesma conexão. Uma divergência interrompe a conversão.

O reembolso integral de uma venda já registrada gera uma reversão. Se vier primeiro, não gera receita nem débito avulso. Sem horário oficial do estorno, refunded_at fica vazio e a reversão usa a hora do recebimento. Sem confirmação de devolução parcial, o sistema recusa valores divergentes. Consulta indisponível retorna 503 antes da gravação e depende de reentrega. A política de retentativas desses dois fornecedores precisa de confirmação. O limite local de 120 entregas por minuto não substitui os limites de cada API.

## Como conectar

1. Em Gateways, clique em Conectar e use uma credencial exclusiva da conta. Cada conexão possui uma URL independente. Mantenha o formulário aberto até salvar.
2. Atenas Pay, TichuPay e GothamPay usam payment.confirmed. Copie a URL, configure o segredo de webhook na plataforma e salve o mesmo segredo na Mousefy. A assinatura inclui o horário e o corpo original, com tolerância de cinco minutos.
3. Na [Marcha](https://docs.somosmarcha.com/webhooks/configurar), cadastre um webhook global para payment.approved e guarde o segredo exibido na criação. Informe esse segredo na Mousefy. O postback por pedido não inclui a [assinatura](https://docs.somosmarcha.com/webhooks/seguranca) e será recusado. O valor é inteiro em [centavos](https://docs.somosmarcha.com/pedidos/criar-pedido). A Marcha pede resposta em até um segundo. Monitore atrasos e reenvios no painel. As entregas são deduplicadas por transação.
4. Para TriboPay e AtomoPay, salve o token primeiro e copie a URL para o postback do checkout.
5. Envie um evento pelo fornecedor e use Verificar recebimento. Configurada significa apenas que a credencial foi salva. Confira o histórico e a venda antes de considerar o fluxo homologado. Os quatro adaptadores assinados não revertem estornos automaticamente. Verifique estornos com o fornecedor.

## Operação e testes

Aplicar na ordem 20261212183044integracoes_pagamento.sql, 20261212230500consultas_pagamento.sql, 20261213010500gateway_marcha.sql e 20261213011000chaves_gateways.sql. O servidor reutiliza APP_BASE_URL HTTPS e as credenciais Supabase existentes. A última migration cria um segredo no Supabase Vault e a função payment_keys exclusiva do servidor para derivar chaves por conexão. Preserve esse segredo ao migrar o banco. Sem novas variáveis de produção. O corpo recebido é criptografado. Não registre credenciais, endereços com token ou payloads nos logs.

Execute npm test, node node_modules/typescript/bin/tsc --noEmit e node node_modules/vite/bin/vite.js build. Execute node tests/payment-gateways-db.mjs com INTELLIGENCE_PG_TEST_DEPS apontando para a instalação isolada de PGlite com pgcrypto. O teste local substitui Vault por uma tabela de teste e verifica acesso, isolamento, duplicatas, atribuição, rotação e reprocessamento. A entrega real e a latência nos painéis externos dependem de contas habilitadas.
