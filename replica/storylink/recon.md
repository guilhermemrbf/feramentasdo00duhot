# Reconhecimento do StoryLink para a Mousefy

Escopo de 10/12/2026. Automatic Post e extensão Chrome para agendar **vídeos com figurinha de link** em contas autorizadas. O primeiro piloto atende à operação interna. A distribuição para clientes depende da homologação.

## Fontes

| Fonte | Evidência |
| --- | --- |
| [Guia público do ScaleReels](https://scalereels.com.br/guias/mapa-scalereels) | Descreve **Stories em Massa** e **Story com link** como fluxos distintos. O guia de Stories em Massa, por si só, não comprova publicação de link em vários perfis. |
| [StoryLink na Chrome Web Store](https://chromewebstore.google.com/detail/scalereels-storylink/ibdehibcmmbpnboadigimfmgjlhoppip) | O fornecedor descreve agendamento no painel, publicação no Chrome ativo, verificação do perfil, recuperação de atraso e retorno de status. |
| [Termos do ScaleReels](https://scalereels.com.br/termos-de-uso) | O levantamento usa páginas públicas e os metadados declarativos do pacote. |
| Manifesto da versão 1.0.3 | Confirma Manifest V3, popup, service worker, permissões de armazenamento, alarmes, abas e execução de scripts. Declara acesso aos domínios ScaleReels e Instagram, incluindo um script no contexto da página do Instagram. O manifesto não revela como a publicação é enviada nem comprova um método autorizado pela Meta. |
| [Referência da Meta para IG User Media](https://developers.facebook.com/documentation/instagram-platform/instagram-graph-api/reference/ig-user/media) | A publicação por API suporta Stories, mas não suporta figurinha de link. |
| [Curso oficial do Business Suite](https://business-auth.facebook.com/business/learn/lessons/introduction-meta-business-suite) e [piloto da Mousefy](../../docs/mousefy-connect-homologacao.md) | A Meta documenta a opção de link e o agendamento no compositor. A Mousefy já observou uma foto com figurinha publicada no horário e verificou o destino do link em um perfil. |
| [Alarmes do Chrome](https://developer.chrome.com/docs/extensions/reference/api/alarms) | Alarmes não acordam o dispositivo. Ao voltar de suspensão, o navegador pode disparar o trabalho fora do horário original. |

Nenhuma sessão autenticada do ScaleReels foi usada neste levantamento. Os estados internos e o protocolo de publicação do fornecedor permanecem sem verificação.

## Telas e fluxo

| ID | Ponto de contato | Referência e aplicação na Mousefy |
| --- | --- | --- |
| S01 | Preparação da mídia | O guia público descreve foto ou vídeo com link, estilo e horário. Na Mousefy, reaproveitar a biblioteca do Drive e o editor, com uma URL por lote e ajustes visuais por mídia. |
| S02 | Seleção do perfil e revisão | O destino faz parte do agendamento. Na Mousefy, mostrar o @ em cada tarefa antes do envio e vincular a tarefa ao ID estável do Instagram e ao workspace. |
| S03 | Extensão no Chrome | O manifesto declara um popup e o fornecedor exige Chrome aberto com Instagram autenticado. Na Mousefy, mostrar instalação pareada, último contato e conta pronta ou pendente de verificação. |
| S04 | Fila e histórico | A loja descreve status, atraso e falhas. Na Mousefy, distinguir preparo, agendamento confirmado, publicação confirmada e revisão necessária. |
| S05 | Compositor e conferência | O Business Suite permite inserir a figurinha e confirmar o horário. A Mousefy usa essa interface no fluxo assistido já validado para uma foto. |

- **F01 · Preparar** | S01 → S02 → S04. Selecionar vídeos do Drive, escolher conta, informar o link do lote e revisar os horários.
- **F02 · Entregar a tarefa** | S04 → S03 → S05. A instalação recebe apenas tarefas da conta vinculada. No piloto, o operador confirma o agendamento no compositor oficial.
- **F03 · Fechar o ciclo** | S05 → S04. Confirmar se a Meta registrou a tarefa e se o Story saiu. Se o resultado for incerto, enviar para revisão antes de outra tentativa.

O número de cliques no painel autenticado do ScaleReels é desconhecido. No piloto da Mousefy, medir tempo total de operação, tempo por perfil, intervenções por Story, diferença entre horário programado e real e quantidade de confirmações ausentes.

## Projeto proposto

O [editor atual](../../src/components/postkit/InstagramStories.tsx) já seleciona a conta, lê o Drive, configura a figurinha e monta o horário. A [extensão atual](../../apps/mousefy-connect/) importa lotes e devolve um comprovante de operador. O [worker](../../src/routes/api.instagram.worker.ts) publica Reels e Stories comuns pela integração oficial. A mudança de base é conectar a agenda e a extensão à mesma fila de Stories com link, com histórico no servidor.

| Entidade proposta | Responsabilidade |
| --- | --- |
| Instalação Chrome | Autorização revogável na Mousefy, escopo por workspace e usuário, versão e último contato. A associação a um perfil do Instagram é registrada quando a identidade estiver confirmada. |
| Tarefa de Story com link | ID único, workspace, conta, mídia referenciada no Drive, URL, título, posição, horário UTC com fuso de exibição, prazo de validade e estado. Uma tarefa por mídia e perfil. |
| Evento de execução | Tentativa, instalação, horário, estado, origem e referência da evidência, quando disponível. Uma declaração do operador tem identificação própria. |

A extensão MV3 pode receber tarefas usando uma autorização limitada da Mousefy e buscar a mídia por uma referência temporária. O servidor concede uma reserva com prazo para uma instalação por tarefa. A retomada verifica se o envio já começou. Se houver chance de a Meta ter aceitado o Story, a tarefa aguarda revisão. Uma tarefa atrasada respeita o prazo escolhido pelo operador. Cada conta exige identidade correspondente. O piloto não presume que abrir várias abas do mesmo perfil do Chrome cria sessões independentes.

**O ponto ainda em aberto é o mecanismo de envio desassistido da figurinha.** A publicação oficial já demonstrada usa o compositor do Business Suite. O manifesto da extensão de referência comprova a existência de acesso ao Instagram no navegador, mas não estabelece que o envio possa ser reproduzido por uma interface autorizada. O projeto opera com confirmação humana enquanto essa capacidade não for comprovada.

## Piloto e critérios de aceitação

Agendar um vídeo neutro em cada uma de duas contas autorizadas da Mousefy, com URLs de teste distintas. Guardar horário previsto, horário observado, perfil, identificador do Story quando visível, destino aberto e registro no painel. Medir o tempo manual por conta. Testar divergência de perfil, desconexão e reinício sem efetuar publicação em uma conta diferente. Verificar que uma falha com resultado ambíguo fica em revisão e que a mesma tarefa não sai duas vezes.

**Estimativa:** tamanho M para fila persistente, extensão pareada e piloto assistido. A automação integral depende de existir um método autorizado de envio. Identidade entre perfis, segurança contra duplicação e prova do link clicável são os pontos críticos. A análise cobre 5 telas, 3 fluxos e 3 entidades. [Matriz de funcionalidades](features.csv)
