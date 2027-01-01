# Mousefy · TikTok review

## Registro de 30/12/2026
- Produto web para criadores independentes. A integração TikTok está restrita ao proprietário e à operação do piloto. A aprovação do app e a auditoria do Direct Post continuam pendentes.
- O primeiro envio foi recusado por conta pública com cliente sem auditoria. Após privar a conta, o Reel 01 agendado para 02h19 de Brasília foi confirmado como publicado às 02h20. O perfil voltou ao modo público e o vídeo manteve o cadeado. Este teste antecedeu a atualização visual.
- Production no Developer Portal confirmou o prefixo https://mousefy.online/ . Usar a barra final no campo Web/Desktop. Termos em /termos-de-uso.html, política em /privacidade e retorno do Login Kit em /api/social/tiktok/oauth/callback. O formulário ainda exige o vídeo antes de salvar. Não trocar as chaves do sandbox.
- O painel mede a fila. Estatísticas do perfil e dos vídeos não estão autorizadas.

## App review · texto do formulário

Mousefy is a web scheduling platform for independent creators. The TikTok integration is currently limited to our sandbox pilot. Login Kit uses user.info.basic to identify the connected creator. With video.publish, creators select their own videos from Google Drive, preview each clip, choose a cover frame, edit the caption, select a privacy setting, review interactions and commercial disclosures, set the time and explicitly approve each post. Mousefy uses Direct Post at that time and displays the processing result in the queue. The pilot restricts publication to Only me. Connecting an account never starts a post. The portal includes video.upload with the Content Posting API, but Mousefy does not request it at login or send drafts to the TikTok inbox.

## Gravação real para análise

1. Gravar somente a aba da plataforma em https://mousefy.online/ com dados de teste, mostrando o endereço, Termos e Privacidade. Omitir senhas, chaves, códigos, links temporários e informações de clientes.
2. Mostrar Automatic Post, TikTok, Login Kit, consentimento e retorno ao perfil correto. Usar sandbox, sem revogar o acesso da operação.
3. Importar conteúdo original autorizado, abrir a prévia, ajustar a legenda e escolher o quadro da capa. Mostrar o perfil e a data com horário.
4. Selecionar manualmente Somente eu. Mostrar interações desmarcadas, restrições do criador, declaração comercial e confirmação de direitos. Exibir consentimento para cada vídeo.
5. Demonstrar um envio autorizado e sua confirmação na fila e no TikTok. Não repetir o Reel 01. Revisar a gravação e anexar MP4 ou MOV de até 50 MB. Não usar simulações como prova.
6. Antes da abertura pública, validar elegibilidade para múltiplos clientes, auditoria do Direct Post, opções de privacidade retornadas para cada criador, regras de conteúdo comercial e autorização de produção. Preservar as restrições do piloto até a aprovação e autorização do responsável.

## Referências

https://developers.tiktok.com/doc/app-review-guidelines
https://developers.tiktok.com/doc/content-sharing-guidelines
https://developers.tiktok.com/doc/content-posting-api-reference-direct-post
