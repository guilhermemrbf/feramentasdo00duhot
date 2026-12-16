# ManyChat na Mousefy

## Primeira entrega

Adicionar a ferramenta ManyChat ao catálogo. O fluxo usa o login da Mousefy, o espaço ativo e a lista de contas do Instagram do espaço. O usuário escolhe uma publicação ou Reel, define a palavra-chave, configura a resposta privada inicial e salva o link. O link só é enviado depois de uma interação válida do destinatário. O painel registra o que a Meta aceitou, bloqueou ou recusou.

## Integração

- Usar as rotas TanStack e a autenticação Supabase da Mousefy.
- Reaproveitar a identificação da conta profissional e o gerenciamento de credenciais no servidor. Solicitar acesso a comentários e mensagens somente na ação explícita de conectar a ferramenta. Preservar a capacidade de publicação do Automatic Post.
- Se a conta existente não oferecer o modo de autenticação necessário, mostrar o motivo e pedir autorização específica. Não reutilizar uma credencial com permissões insuficientes.
- Adicionar uma migration para regras, eventos, fila, contatos e histórico da ferramenta. Isolar por espaço e conta. Manter segredos e eventos recebidos fora do acesso direto do navegador.
- Validar o corpo bruto com a assinatura da Meta, deduplicar por conta, processar em fila persistente e registrar falhas. Reusar as regras de cumprimento de janela, espera e descadastro verificadas no Entrelinha.
- Evitar consultas em pipeline na conexão de transações se houver um cliente PostgreSQL direto. Preferir as convenções de acesso ao Supabase da Mousefy quando cobrirem a operação.

## Aceite

1. Usuários de outro espaço não conseguem ler ou modificar regras, contatos e conversas.
2. Um comentário de teste autenticado gera no máximo uma resposta privada inicial.
3. Uma resposta válida no Direct libera o link cadastrado. Uma resposta antiga, duplicada ou após descadastro não dispara o fluxo.
4. A tela mostra a conta, os estados e um motivo acionável de erro.
5. Os testes existentes do Automatic Post passam. O aceite com Instagram real exige conta de teste autorizada e validação após o deploy.

## Checkpoint

O responsável autorizou a implementação na branch feat/manychat, uma migration nova e acesso isolado por espaço. A permissão de mensagens deve ser solicitada somente ao conectar a conta. O Automatic Post permanece fora do escopo de alterações. A publicação depende de validação prévia.

## Validação e publicação

- O projeto usa Node 24.x, Vite, TanStack Start e Nitro. O script de testes é `npm test` e executa `node --experimental-strip-types --test tests/*.test.mjs`. Para os testes novos isolados, executar `node --experimental-strip-types --test tests/manychat*.test.mjs` quando os arquivos existirem.
- Executar `npm run lint`, `npx tsc --noEmit` e `npm run build`. O build na Vercel usa `NITRO_PRESET=vercel npm run build` e exige variáveis públicas e de servidor específicas, conforme vite.config.ts. Não incluir segredos em arquivos versionados.
- O ambiente local observado tem Node 26.15.0 e não tem Bun no PATH. O lockfile é bun.lock. Preferir Node 24 e instalação com Bun usando lockfile congelado quando disponível. A ausência de Bun não comprova falha de testes.
- A configuração vercel.json suporta build para Vercel. Uma branch pode servir como preview separado se o projeto estiver conectado ao Git e as variáveis de Preview apontarem para um ambiente autorizado. Não aplicar migrations em produção nem publicar sem validar o destino. A disponibilidade de credenciais e do preview ainda precisa ser confirmada.
- As políticas e os testes de isolamento da migration precisam ser verificados em banco de teste. A validação com Instagram real depende de uma conta autorizada e de configuração Meta. Nenhum resultado de teste é registrado neste checkpoint.
## Configuração do ManyChat

Use projeto e domínio de homologação com HTTPS, banco isolado e variáveis de servidor. Aplique a migration 20261215150000manychat.sql após as migrations da Mousefy. Preserve o aplicativo e o callback do Automatic Post.

- Para o 00duHot Publisher, use uma configuração separada de Login Unificado com instagram_basic, instagram_manage_comments e instagram_manage_messages. Defina MANYCHAT_UNIFIED_LOGIN_CONFIG_ID e MANYCHAT_META_APP_ID, e cadastre o segredo do app em MANYCHAT_WEBHOOK_APP_SECRET. Para um app com Instagram Login, defina MANYCHAT_INSTAGRAM_APP_ID e MANYCHAT_INSTAGRAM_APP_SECRET. Reaproveite APP_BASE_URL, META_GRAPH_API_VERSION e INSTAGRAM_TOKEN_ENCRYPTION_KEY do ambiente da Mousefy. O callback OAuth termina em /api/manychat/oauth/callback.
- Cadastre /api/manychat/webhook/instagram na Meta, com o segredo de assinatura MANYCHAT_WEBHOOK_APP_SECRET e o mesmo token em MANYCHAT_WEBHOOK_VERIFY_TOKEN e no painel. Assine comments e messages. Use conta profissional autorizada e confira o perfil selecionado no consentimento.
- Configure uma chamada periódica a POST /api/manychat/worker com Authorization Bearer e o valor de MANYCHAT_WORKER_SECRET. Use um valor aleatório forte. A fila não é processada sem o agendador.
- Abra Ferramentas → ManyChat. Selecione a conta, autorize, salve a regra e ative. Com a segunda conta de teste, comente a palavra exata, confira o primeiro Direct, responda e confirme o destino do link. A Meta pode colocar a primeira mensagem em Solicitações.
- O primeiro MVP tem palavra-chave exata, uma publicação ou todas, mensagem privada, URL HTTPS, pausa e histórico recente. A interface não inclui editor visual de fluxos nem Live Chat. Se o token expirar, refaça a autorização da conta. Pausar ou desconectar cancela envios que ainda não começaram. Uma requisição que já chegou à Meta pode ter sido aceita.

Referências [Instagram Login](https://developers.facebook.com/documentation/instagram-platform/instagram-api-with-instagram-login/business-login), [respostas privadas](https://developers.facebook.com/documentation/instagram-platform/private-replies) e [webhooks](https://developers.facebook.com/documentation/instagram-platform/webhooks/setup).

## Evidências locais em 15/12/2026

- 354 testes aprovados. Os testes da Meta usam respostas simuladas.
- Migration e fila validadas em PostgreSQL local via PGlite com isolamento, deduplicação, resposta privada, retomada, descadastro, pausa, desconexão e retentativa.
- Build Vite e Nitro aprovado com Node 26 e heap de 4 GB. Chrome verificou a proteção da rota em 390 e 1440 px. O servidor local verificou o challenge do webhook, o callback sem state e o bloqueio do worker sem credencial.
- ESLint passou nas novas rotas e serviços. O lint global sinalizou formatação prévia. O TypeScript global já aponta uma incompatibilidade no parâmetro biblioteca de Automatic Post. Esse arquivo ficou fora do escopo.
- Nenhuma alteração aplicada no Supabase hospedado. Deploy e teste com o Instagram real ainda pendentes.
