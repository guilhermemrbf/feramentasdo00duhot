# Automatic Post • Um vídeo do Drive, várias redes

## Decisão de produto

Prioridade de engenharia e solicitação de acesso para o TikTok. Em paralelo, validar o YouTube Shorts, que pode chegar primeiro ao público se a aprovação do TikTok demorar. Facebook Reels é a próxima expansão. X só com orçamento e limite de gasto definidos. Pinterest fica para a etapa seguinte.

Manter o Instagram em seu fluxo atual. Nenhum cliente deve passar a publicar em outra conta por atualizar a Mousefy. Cada novo destino precisa de uma escolha do cliente. Mousefy Direct permanece exclusivo do Instagram. Não reaproveitar automaticamente CTAs de comentários, capas, links ou trilhas licenciadas para uma rede específica.

## Como o usuário vai agendar

1. Em Automatic Post › Contas, conectar canal ou perfil via OAuth. Mostrar avatar, nome, rede, permissões e opção Desconectar.
2. Na Biblioteca, importar uma pasta do Drive uma vez. Selecionar o vídeo e marcar as contas desejadas. Exibir uma prévia por vídeo, incluindo o horário no fuso do cliente.
3. Preencher separadamente legenda, título e preferências. Mostrar a disponibilidade real dos controles de cada rede. Exigir autorização explícita depois da revisão. Ao mudar mídia, destino ou texto, pedir nova confirmação antes de publicar.
4. No calendário, mostrar uma linha por vídeo com situação por perfil. Exemplo de estados possíveis no mesmo horário — Instagram publicado, TikTok processando e YouTube agendado. Permitir corrigir só o destino com problema.

## Implementação local já disponível

- src/lib/automatic-post-tiktok.server.ts consulta o criador, valida opções e transfere o vídeo. O recibo publish_id permite consultar o processamento.
- src/lib/automatic-post-youtube.server.ts envia em sessão resumível e verifica se o YouTube confirmou o horário.
- src/lib/automatic-post-dispatch.server.ts recebe a tarefa reservada, exige resolução de autorização e mídia pelo servidor, confere conta, versão e horário e separa os resultados.
- supabase/migrations/20261224194000_automatic_post_destinations.sql é uma proposta local de fila restrita ao servidor. Reserva por destino e evita duplicação da mesma revisão no mesmo horário. Ainda não aplicada.
- Piloto com MP4 ou MOV de até 50 MB pela biblioteca existente. O mesmo item é referenciado por rede, mas cada provedor ainda exige transferência própria.

## Próximas etapas e critérios de liberação

1. Preparar os apps e credenciais de homologação em cofre do servidor. OAuth com state de uso único, PKCE quando suportado, vínculo por organização e ID externo, renovação protegida e revogação. Conferir o canal selecionado. Login Google da Mousefy não autoriza postar no YouTube.
2. Desvincular a origem do Drive da exigência atual de uma conta Instagram conectada antes de atender clientes só de TikTok ou YouTube. Preservar importações existentes. Medir dimensão, duração e formato no servidor. Verificar revisão e checksum com createDriveReader().download antes de transferir.
3. Criar a tela acima atrás de um controle de acesso por organização. No servidor, validar permissões, assinatura, consentimento, arquivo e preferências por destino em transação. Nunca gravar tokens em settings. Registrar aprovação e histórico por usuário. Definir retenção e remoção dos recibos antes de habilitar exclusão de mídias vinculadas.
4. Conectar a fila ao executor em nuvem. Gravar o resultado somente se o lease ainda for válido. Recuperar tarefas interrompidas para revisão, sem reenvio cego. Consultar a plataforma até obter confirmação, ID e link público. Só permitir nova tentativa após erro definitivo. Lidar com cancelamento remoto, inclusive de uploads já agendados no YouTube, e verificar o plano antes de publicar.
5. Fazer primeiro piloto privado com vídeo original, sem música de terceiros. Testar desconexão, recusa de permissão, mudança de arquivo, conta trocada, fuso, cancelamento, dupla execução, queda após upload e falha isolada. Confirmar manualmente os dois recibos na plataforma. Só então ativar para um grupo de clientes e medir taxa de sucesso, atraso e custo por vídeo.

## Exigências por plataforma

- [TikTok — diretrizes](https://developers.tiktok.com/doc/content-sharing-guidelines/) e [Direct Post](https://developers.tiktok.com/doc/content-posting-api-reference-direct-post/). Solicitar video.publish e auditoria para o SaaS. Sem auditoria, até cinco usuários em 24 h, contas privadas e SELF_ONLY. Exibir dados recentes da conta, prévia, escolha manual de privacidade, interações desmarcadas por padrão, declarações comerciais, IA e confirmação de uso musical conforme o conteúdo. Validar o fluxo de agendamento na revisão. Publicar pelo servidor no horário, sujeito ao processamento. Não criar um replicador indiscriminado de conteúdo alheio nem aplicar marca promocional da plataforma. Rascunhos exigem finalização pelo usuário.
- [YouTube — envio](https://developers.google.com/youtube/v3/docs/videos/insert), [publishAt](https://developers.google.com/youtube/v3/docs/videos#status.publishAt), [Shorts](https://support.google.com/youtube/answer/15424877?hl=pt-BR). Ativar Data API v3 e solicitar youtube.upload, validar tela de consentimento, verificação OAuth e cota no projeto. Confirmar público infantil e declarações aplicáveis. O YouTube classifica automaticamente vídeos verticais ou quadrados de até 3 minutos em canais padrão. Conteúdo acima de 1 minuto com reivindicação ativa de Content ID pode ser bloqueado. A fila local antecipa o envio em até 30 minutos, no modo privado com publishAt. Confirmar também a publicação final.
- [Facebook Reels](https://developers.facebook.com/docs/video-api/guides/reels-publishing/). Validar Página, token e permissões próprias. Agendamento nativo de Página. Não pressupor que a conexão Instagram já concede esse acesso.
- [X — preços](https://docs.x.com/x-api/getting-started/pricing), [mídia](https://docs.x.com/x-api/media/quickstart/media-upload-chunked) e [posts](https://docs.x.com/x-api/posts/create-post). Fila própria, upload, processamento e criação do post. Simulação de 120 posts por mês a US$ 0,015 ou US$ 0,20 com URL resulta em US$ 1,80 ou US$ 24 somente para criação. Conferir mídia, leituras e tarifas vigentes no console antes de cobrar clientes.
- [Pinterest](https://github.com/pinterest/api-description/blob/main/v5/openapi.yaml). Validar acesso de app e autorização para criar Pins de vídeo. Prever fila própria.

## Testes locais

Rodar node --experimental-strip-types --test tests/automatic-post-tiktok.test.mjs tests/automatic-post-youtube.test.mjs tests/automatic-post-dispatch.test.mjs e node tests/automatic-post-destinations-postgres.mjs com INTELLIGENCE_PG_TEST_DEPS apontando ao pacote de testes com PGlite. Os testes usam dados sintéticos e não publicam.
## Atualização do piloto • 24 de dezembro

A navegação, os formulários, os retornos OAuth, a consulta de recibos e o processamento por rede já estão no código local. Esta atualização substitui as etapas de implementação descritas acima. A biblioteca reutiliza a importação de Reels existente. A prévia é privada e temporária. Os testes de interface usam perfis simulados.

### Ativação separada

- Aplicar primeiro 20261224193500_social_oauth_connections.sql e depois 20261224194000_automatic_post_destinations.sql no ambiente de teste. Validar acesso restrito a service_role e a operação correta.
- Criar cliente web separado no Google Cloud, ativar YouTube Data API v3, revisar consentimento e contas de teste. Definir YOUTUBE_CLIENT_ID, YOUTUBE_CLIENT_SECRET e YOUTUBE_CALLBACK_URL. Retorno de produção https://mousefy.online/api/social/youtube/oauth/callback.
- TikTok for Developers requer Login Kit e Content Posting API Direct Post. Definir TIKTOK_CLIENT_KEY, TIKTOK_CLIENT_SECRET e TIKTOK_CALLBACK_URL. Retorno de produção https://mousefy.online/api/social/tiktok/oauth/callback.
- O endereço de início deve ter a mesma origem do retorno. Reutilizar a chave de criptografia já configurada sem rotacioná-la. Nunca enviar segredos ao navegador.
- Inicialmente manter AUTOMATIC_POST_YOUTUBE_ENABLED e AUTOMATIC_POST_TIKTOK_ENABLED desativadas. Verificar login, retorno OAuth, reconexão, prévia e conta escolhida sem publicações. Os dois seletores de rede usam /automacao-instagram?provider=youtube&section=accounts e /automacao-instagram?provider=tiktok&section=accounts.
- Em homologação, com acesso restrito aos testadores, chamar POST /api/instagram/worker?job=youtube e POST /api/instagram/worker?job=tiktok com Bearer do executor existente por agendamento protegido. Habilitar a flag de cada rede apenas no ambiente em teste quando o executor estiver validado. Não alterar o cron de Instagram. YouTube publishAt resulta em publicação pública futura, portanto para um ensaio privado usar só a prévia ou simulação. TikTok usa a privacidade escolhida pelo titular.
- A tela cancela somente envios locais antes da transmissão. Alterações posteriores e cancelamentos de vídeos já entregues ao YouTube devem ser feitos na plataforma. Desconexão não cancela publicação já programada remotamente.

## YouTube Shorts no Automatic Post

- A biblioteca aceita importação de uma pasta do Drive em workspace com acesso aprovado, inclusive sem conta Instagram. A migration 20261230052000_youtube_drive_import.sql preserva os itens importados pelo fluxo anterior. A pasta precisa ser compartilhada como Leitor com a integração e conter a subpasta de confirmação exibida no painel. O limite da importação é MP4 ou MOV de até 50 MB.
- A conexão exige YOUTUBE_CLIENT_ID, YOUTUBE_CLIENT_SECRET e YOUTUBE_CALLBACK_URL. Antes de habilitar o envio, verifique a configuração do Google Cloud, os escopos, a autorização do canal e os requisitos da YouTube Data API. O agendamento usa um upload privado com uma data futura para tornar o Short público.
- A migration 20261230053000_configure_youtube_worker.sql apenas instala a configuração opcional. Para ativar o job separado do YouTube após a validação, um operador autorizado chama `select public.set_youtube_worker_active(true);` e habilita AUTOMATIC_POST_YOUTUBE_ENABLED no servidor. A chamada com false pausa o job. Verifique separadamente o estado do job, a origem do worker e as credenciais do YouTube. O cron usa o Bearer já provisionado no Vault e só chama o worker quando há trabalho do YouTube.
- Desconectar impede novos envios por aquela conexão. Para cancelar um Short que o YouTube já recebeu, use o YouTube Studio. A fila local só cancela antes do envio.
