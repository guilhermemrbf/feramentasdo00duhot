# Métricas do Instagram no Automatic Post

## Arquitetura encontrada

- Produção usa a Vercel e o Supabase. O aplicativo padrão identificado no código é **00duHot Publisher** (ID `2201393490722211`, configuração de Login Unificado `2579077412515904`). Uma configuração Meta própria por workspace pode substituir a configuração padrão. Os IDs são públicos.
- O botão de conexão usa Login Unificado. O callback `/api/instagram/oauth/callback` confere estado, expiração e usuário/workspace. Os tokens ficam criptografados com AES-GCM no servidor. Há caminhos legados de Instagram Login e Facebook Login com credenciais próprias. O Instagram Login já tenta renovar o token de longa duração antes de expirar. Reautorize quando a Meta rejeitar uma credencial que não pode ser renovada.
- A publicação registra `meta_container_id` antes do processamento e só grava `meta_media_id` como publicado após receber a confirmação final. O job usa checkpoints para que uma resposta ambígua não repita a publicação.
- A fila de métricas usa `claim_instagram_analytics` e `finish_instagram_analytics`. O catálogo e o agendamento ficam em `private.instagram_analytics_media` e `private.instagram_analytics_sync`. O painel consulta métricas persistidas por workspace. Não precisa consultar a Meta a cada visita.
- Em produção, foram encontradas quatro conexões por Login Unificado, o agendamento de métricas pausado e o cofre sem a credencial do worker. A ativação exclusiva de métricas utiliza a origem esperada e mantém a publicação no estado anterior.

## Configure e valide na Meta

1. Abra **Meus apps**, selecione o aplicativo que pertence ao workspace e abra **Login do Facebook para Empresas → Configurações**. Confirme o ID da configuração ativa, o tipo de token de usuário do sistema e o ativo da conta profissional do Instagram.
2. Confirme **Domínios do aplicativo** e o callback HTTPS exato em **URIs de redirecionamento OAuth válidos**. Para o domínio Vercel padrão usado neste projeto, a URI é `https://mausehot.vercel.app/api/instagram/oauth/callback`. Compare com o domínio indicado na tela de conexão se o workspace usar outra origem configurada.
3. No Login Unificado, confira `instagram_basic` e `instagram_content_publish` e inclua `instagram_manage_insights` na configuração se a Meta a disponibilizar para esse aplicativo. No Instagram Login direto, verifique `instagram_business_basic` e `instagram_business_manage_insights` para leitura de Insights. No Facebook Login clássico, além de `instagram_basic` e `instagram_manage_insights`, mantenha as permissões de página necessárias para encontrar a conta vinculada. Use o host correspondente ao token.
4. Em **App Review → Permissões e recursos**, confira Standard Access, Advanced Access e os requisitos apresentados para o caso de uso. Se o aplicativo estiver em desenvolvimento, valide com uma conta profissional autorizada como administradora, desenvolvedora ou testadora. Para clientes externos, confirme a revisão e a verificação exigidas no painel antes de liberar. Depois de alterar permissões, reautorize a conta e rode a sincronização.
5. As rotas de política de privacidade e instruções de exclusão da Mousefy ficam em `/privacidade` e `/exclusao-de-dados`. A segunda é um procedimento de solicitação, não um callback automático de exclusão. A coleta periódica usa cron e chamadas Graph API. A disponibilidade de webhooks e o modo efetivo do app precisam ser confirmados no painel autenticado da Meta.
6. Em **Automatic Post → Métricas**, confira seguidores e data da coleta. Para validar Reels, escolha uma conta autorizada que possua uma publicação acessível, compare `views`, curtidas e comentários com os Insights oficiais e confirme o histórico em duas coletas distintas. Um campo ausente é exibido como indisponível.

## Referências oficiais

- [Instagram Login e Login Unificado](https://developers.facebook.com/docs/instagram-platform/)
- [Campos de Insights da conta](https://developers.facebook.com/docs/graph-api/reference/shadow-ig-user/insights/)
- [Coleção oficial da Meta para Instagram](https://www.postman.com/meta/instagram/)
- [Permissões](https://developers.facebook.com/docs/permissions/)
- [Limites da Graph API](https://developers.facebook.com/docs/graph-api/overview/rate-limiting/)
- [Erros da Graph API](https://developers.facebook.com/docs/graph-api/guides/error-handling/)
- [Webhooks do Instagram](https://developers.facebook.com/docs/graph-api/webhooks/getting-started/webhooks-for-instagram/)
