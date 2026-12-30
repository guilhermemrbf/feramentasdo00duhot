# Mousefy · Automatic Post para TikTok

**Piloto privado de agendamento.** A disponibilidade geral permanece em “Em breve”. O piloto permite agendar com a opção “Só eu” (`SELF_ONLY`) para o usuário e o workspace configurados. O fluxo foi verificado localmente com respostas simuladas. A execução com o app do TikTok precisa de validação no ambiente autorizado.

## Como o agendamento deve funcionar

1. O titular conecta o TikTok ao workspace com Login Kit. Registrar o retorno exato em /api/social/tiktok/oauth/callback e aprovar os escopos user.info.basic e video.publish. Manter TIKTOK_CLIENT_KEY, TIKTOK_CLIENT_SECRET e TIKTOK_CALLBACK_URL no servidor. O estado OAuth é de uso único. Conferir a identidade remota e a renovação do token.
2. A pessoa escolhe a conta, vê o vídeo e o perfil, edita o texto, escolhe privacidade e horário com fuso. Comentários, Dueto e Costura partem desmarcados e respeitam a conta. Para publicidade de terceiros, exigir a política de conteúdo de marca e visibilidade pública ou amigos. Informar conteúdo gerado por IA quando aplicável. Confirmar os direitos de música. Nenhuma mídia deve ser enviada antes do consentimento.
3. A Mousefy registra o horário e a revisão do arquivo. O Direct Post documentado inicia o envio ao ser chamado. Por isso, cabe ao worker executar no horário. O agendamento pode ser cancelado antes do despacho. A publicação pode demorar enquanto o TikTok processa o vídeo.
4. Revalidar acesso, conta, arquivo e consentimento. No despacho pelo Drive, o worker entrega ao TikTok uma URL temporária no prefixo verificado, por `PULL_FROM_URL`. A URL não contém credenciais nem aponta diretamente para o Drive.
5. Guardar o publish_id e consultar o status. Apenas PUBLISH_COMPLETE confirma o envio concluído. FAILED exige diagnóstico. Uma inicialização inconclusiva exige revisão antes de repetir. Depois de 24 h do horário previsto, na consulta seguinte, um recibo ainda inconclusivo vai para revisão, inclusive se a consulta falhar.

## Critérios para abrir o piloto

| Frente | Evidência exigida |
| --- | --- |
| App TikTok | Conferir titular, ambiente, Login Kit, Content Posting API com Direct Post, callback HTTPS, escopos, políticas e domínio no portal. Sandbox e cliente sem auditoria têm regras próprias. |
| Biblioteca | Importar o vídeo sem exigir conta Instagram. Verificar prévia reproduzível, revisão do arquivo, orientação, duração máxima da conta, tamanho e codec real. Validar capa por quadro no aplicativo. |
| Hospedagem | Verificar o prefixo no TikTok, o acesso HTTPS sem redirecionamento e a remoção dos temporários. Testar arquivo grande, expirado e adulterado. |
| OAuth | Testar duas contas controladas em workspaces diferentes, expiração, renovação, cancelamento, revogação remota ao desconectar e tentativa de reaproveitar autorização. A remoção atual é local. |
| Fila | Em ambiente isolado, configurar o acionamento periódico do worker, validar horário em Brasília, reinício, cancelamento, concorrência e ausência de envio duplicado. Testar 429 e falhas temporárias com espera limitada. Medir capacidade antes de liberar volume. |
| Recibos | Confirmar no perfil privado, conciliar publish_id e ID final quando disponível, guardar o motivo de falha sem segredos e validar notificações. Simular timeout em cada etapa. |
| Produto | Gravar o fluxo de permissão, prévia, edição, agendamento, cancelamento e status para auditoria. Conferir em celular e computador. Não inserir marca promocional automática nem republicar conteúdo arbitrário de terceiros. |
| Lançamento | Usar conta privada autorizada e SELF_ONLY no piloto sem auditoria, quando permitido pelo app. Solicitar auditoria para visibilidade pública. Só liberar após resultado real, auditoria e aprovação da operação. Interromper novas entradas em falha, preservar recibos e reconciliar antes de qualquer repetição. |

## Configuração do executor do piloto

O ambiente autorizado precisa de `TIKTOK_OAUTH_PILOT_ENABLED=true`, um único par de usuário e operação na tabela protegida `tiktok_pilot_access`. O servidor confirma a titularidade atual pelo RPC `tiktok_pilot_owner`. Para habilitar a fila, em produção, confirmar o domínio no TikTok, registrar verified_media_prefix na linha do piloto como https://mousefy.online/api/social/tiktok/media/ e ativar o cron abaixo. A chave fica no Vault e o RPC tiktok_pilot_media_config é exclusivo do servidor. AUTOMATIC_POST_TIKTOK_ENABLED=false interrompe o piloto. O acesso geral continua desativado.

A migração `20261229020000_scope_automatic_tiktok_worker.sql` limita a fila do TikTok ao workspace, ao aprovador e à privacidade do piloto. A migração `20261229021000_configure_tiktok_pilot_worker.sql` disponibiliza o acionamento pelo operador via `set_tiktok_pilot_worker_active(true)`. A instalação das migrações mantém o cron sem novas ativações. O RPC exige o destino do worker ativo em `https://mousefy.online` ou `https://mausehot.vercel.app` e o Bearer do worker já cadastrado no Vault. A chamada com `false` pausa novas execuções periódicas do piloto.

## Limites operacionais

A documentação limita clientes sem auditoria a até cinco usuários em 24 horas, com contas privadas. A cota do criador varia e é compartilhada com outros aplicativos. A referência de cerca de 15 posts diários não constitui garantia. Separar o limite comercial da Mousefy do limite efetivo do TikTok. Controlar as chamadas por token, incluindo até seis inicializações e 30 consultas de status por minuto, e respeitar as respostas de limitação.

## Verificação local

Executar os testes automatic-post*, social* e tiktok* com node --experimental-strip-types --test. Executar também tests/social-oauth-postgres.mjs e tests/automatic-post-destinations-postgres.mjs em PostgreSQL descartável. Conferir o TypeScript e a compilação isolada do aplicativo. As travas do cliente, callback, fila e worker devem continuar ativas para usuários comuns, inclusive com configuração de ambiente habilitada.

## Documentação oficial

- [Diretrizes, auditoria e consentimento](https://developers.tiktok.com/doc/content-sharing-guidelines)
- [Inicialização do Direct Post](https://developers.tiktok.com/doc/content-posting-api-reference-direct-post)
- [Transferência de mídia](https://developers.tiktok.com/doc/content-posting-api-media-transfer-guide)
- [Consulta de status](https://developers.tiktok.com/doc/content-posting-api-reference-get-video-status)
- [Tokens e revogação](https://developers.tiktok.com/doc/oauth-user-access-token-management)
- [Sandbox](https://developers.tiktok.com/doc/add-a-sandbox)
