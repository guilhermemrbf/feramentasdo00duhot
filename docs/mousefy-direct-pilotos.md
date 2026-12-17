# Mousefy Direct • três pilotos

## Destino e limites

A branch de trabalho é `feat/manychat` no repositório `guilhermemrbf/feramentasdo00duhot`. A homologação usa https://mousefy-manychat-homologacao.vercel.app. O projeto Vercel deste diretório é o de homologação. O escopo da CLI consultado em 17/12/2026 não encontrou o projeto de produção indicado na documentação anterior. Antes de promover, confirme domínio, equipe, banco e branch na Vercel. Preserve também as mudanças de suporte de `feat/supabase-vercel-migration`. Não substitua a branch remota por uma cópia local desatualizada.

## Banco e fila

1. No diretório da aplicação, confira o nome do projeto em `.vercel/project.json` e compare a referência de `supabase/.temp/linked-project.json` com o projeto autenticado. Na CLI Supabase 3.6, use a referência explícita em `--remote=<ref>`. Faça as consultas de inspeção com `--read-only`.
2. A verificação inicial encontrou o esquema base ManyChat e a tabela de posts sem histórico de migrations. Se as colunas ainda não existirem, após autorização aplique em uma única transação `20261217185000manychat_scheduled.sql` e depois `20261217190000manychat_buttons.sql`. A segunda migration impede que uma regra aguardando publicação corresponda a todos os posts. Evite reaplicar a base ou usar db push nesse banco. Valide antes com `node tests/manychat-scheduled-postgres.mjs` em PGlite.
3. Já havia uma tarefa pg_cron a cada minuto para POST em `/api/manychat/worker` na homologação. Preserve a autenticação Bearer e evite duplicar o agendamento. Confira no retorno HTTP se o worker responde 200. Sucesso do agendador comprova somente que executou a tarefa.
4. Antes do primeiro teste, confira os nomes de variáveis em [Configuração do ManyChat](manychat-implementacao.md). Configure o aplicativo Meta correto e use as rotas `/api/manychat/oauth/callback` e `/api/manychat/webhook/instagram` em HTTPS. Confira assinatura, eventos comments, messages e messaging_postbacks e vínculo da conta. Mantenha as credenciais no servidor. A conexão do Automatic Post para publicar não garante permissão de mensagens.

## Aceite

Selecione o espaço e a conta autorizada. Valide uma regra por vez. Confira o arquivo do guia em cada link antes de ativar.

| Comentário | PDF conferido | Conteúdo esperado |
| --- | --- | --- |
| MUSE | [01](https://gmr-guias.pages.dev/pdf/GMR-01.pdf) | Auditoria do Instagram |
| PROMPTS | [09](https://gmr-guias.pages.dev/pdf/GMR-09.pdf) | Prompts para Muse |
| SKILL | [30](https://gmr-guias.pages.dev/pdf/GMR-30.pdf) | Testes de aplicativo |

Confirme que o post agendado aguarda o ID de mídia publicado, que comentários em outro post não disparam essa regra e que uma repetição do evento não duplica a mensagem. No modo com botões, responda à primeira DM e confira cada destino no cliente Instagram. Registre separadamente a aceitação da API e a entrega observada. Se a Meta recusar ou o resultado ficar incerto, pause a regra e revise o histórico antes de reenviar. Para voltar à versão anterior, pause as regras novas, confirme que não há envios em andamento e restaure a implantação da aplicação preservando os dados.
