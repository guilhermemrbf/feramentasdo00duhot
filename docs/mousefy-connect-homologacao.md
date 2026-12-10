# Mousefy Connect · Plano de homologação

## Capacidade confirmada

- O Automatic Post exporta um lote JSON com conta, operação, mídia por nome, horário, link, título e posição. A extensão Manifest V3 importa o lote e guarda o estado na sessão do Chrome. O arquivo de mídia é selecionado separadamente no compositor.
- A API pública de publicação do Instagram não documenta parâmetros para criar a figurinha nativa de link em Stories. A Meta documenta agendamento no Business Suite e descreve a opção de link em seu curso. A combinação precisa ser comprovada com destino exclusivo Instagram, pois a interface também atende ao Facebook.
- `externally_connectable` pode transportar mensagens entre Mousefy e a extensão. Native Messaging pode ligar a extensão a um processo local. Nenhum dos dois concede acesso adicional ao Instagram. Native Messaging fica fora do piloto.

## Piloto autorizado

1. Selecionar um único perfil de teste na Mousefy e conferir o mesmo @ no Business Suite. Confirmar o destino antes de enviar.
2. Preparar `mousefy-connect-teste.jpg` (1080 × 1920) com URL `https://example.com/`, título **Teste Mousefy** e um horário futuro sob o fuso da operação. Exportar da Mousefy e importar na extensão.
3. Carregar a imagem no compositor oficial. Escolher apenas Instagram. Conferir se a Meta oferece uma figurinha clicável e se preserva o link ao selecionar **Agendar**. Se não oferecer, testar a figurinha no app do Instagram em modo assistido e registrar que houve publicação manual.
4. Registrar separadamente o comprovante de agendamento da Meta, a publicação observada no perfil certo e a abertura de `https://example.com/` a partir de outro perfil autorizado. Guardar apenas identificadores, horários e evidências sanitizadas. Até existir uma confirmação correlacionável, registrar o retorno como **informado pelo operador**.

## Integração após o piloto

- Usar origem explícita da Mousefy, validar remetente e versão da extensão, emitir autorização de instalação revogável e limitar cada acesso à operação, à conta e à tarefa autorizadas pelo servidor. Usar referências de mídia com validade curta. Guardar IDs estáveis e impedir a reaplicação de tarefas.
- Transicionar de pendente para preparação, aguardando ação, envio, confirmação, falha, revisão ou cancelamento. Reservar estados confirmados para evidência correspondente. Em resposta ambígua, parar em revisão e conferir o Planner ou o Story.
- Repetir com vídeo real, lote com links distintos e uma segunda conta de operação independente antes de avaliar clientes. Cobrir sessão expirada, reinício do Chrome, revogação, tentativa fora do escopo, duplicatas e falha de publicação. A opção de Stories com link depende de elegibilidade e permissões em cada perfil.
- Homologar a integração com acesso restrito, suíte verde, auditoria de permissões e procedimento de rollback para o fluxo assistido. A primeira execução real é condição para decidir se é viável agendar Stories com link em escala.

## Evidência atual

- 17 testes da extensão passaram, incluindo integração local no Chrome, JPEG real, contrato de lote misto, escopo, persistência na sessão e regras de duplicidade.
- A suíte da plataforma passou em 159 de 160 testes. A falha do pacote Hot Profiles é uma diferença de bytes CRLF/LF no README no Windows, reproduzida no teste de empacotamento. Tratar separadamente antes da liberação.
- No piloto de 10/12/2026, o compositor do Business Suite aceitou a figurinha **Teste Mousefy** com destino `https://example.com/`. A aba **Stories → Programado** mostrou um Story de foto apenas para o Instagram às 11h55 BRT. Depois da publicação, **Stories → Ativo** mostrou 11h55 como hora de publicação. No Instagram, abri o Story `4049134830759053855` do perfil de teste, cliquei na figurinha e em **Acessar link**. O redirecionamento abriu **Example Domain** em `https://example.com/`.
- O agendamento do piloto foi configurado manualmente pelo compositor e executado pela Meta no horário. O teste comprova esse fluxo em um perfil e ainda não valida o envio ou a reconciliação pela extensão, nem a cobertura em perfis de clientes.

## Referências oficiais

- [Publicação pela Instagram API](https://developers.facebook.com/docs/instagram-platform/instagram-api-with-instagram-login/content-publishing/)
- [Agendamento de Stories no Business Suite](https://business-auth.facebook.com/business/learn/lessons/instagram-stories?locale=en_GB)
- [Editor de Stories e links no Business Suite](https://cb-iq.facebook.com/business/learn/lessons/introduction-meta-business-suite)
- [Comunicação web–extensão](https://developer.chrome.com/docs/extensions/reference/manifest/externally-connectable)
- [Native Messaging](https://developer.chrome.com/docs/extensions/develop/concepts/native-messaging)
