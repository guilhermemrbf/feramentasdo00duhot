# Telegram Sync para Chrome 0.4.1

## Download direto do Telegram Web

1. Carregue o pacote compilado em `chrome://extensions` com **Carregar sem compactação**. Para gerar o pacote, use `npm ci` e `npm run build`.
2. Recarregue a aba do Telegram Web depois de instalar ou atualizar a extensão. Abra a conversa e mantenha a aba do Telegram visível durante o lote.
3. No painel lateral, clique em **Analisar conversa**. Quando a contagem por tipo aparecer, selecione os tipos e clique em **Iniciar download**. O Chrome entrega os arquivos na pasta de downloads configurada no navegador.

O download direto usa os controles de download que o Telegram Web disponibiliza nas versões A e K. Sem acesso ao botão nativo de baixar, a mensagem fica de fora. A análise percorre o histórico que o site carrega pela rolagem e conta mensagens com mídia por tipo. Ela termina quando a rolagem deixa de trazer novas mensagens. O download procura somente os itens levantados na conversa analisada. O painel informa quantas solicitações foram feitas. Consulte **Downloads do Chrome** para confirmar as transferências.

O fluxo direto usa a conta que já está aberta no Telegram Web. Funciona sem licença, QR, API ID ou API Hash. O script da página usa somente a interface visível da conversa e o menu nativo de cada mensagem. A extensão mantém separadas as funções avançadas.

## Funções avançadas

Abra **Funções avançadas** para encaminhar mensagens, editar links, automatizar publicações ou usar o download via API. Informe a licença Mousefy, o telefone, o API ID e o API Hash obtidos em [my.telegram.org](https://my.telegram.org/apps). A autorização é feita pelo código que o Telegram envia e, se solicitada, pela senha de duas etapas.

A sessão da API, a licença e os dados de conexão ficam em memória no painel lateral. O progresso da automação, os backups e o histórico das operações avançadas ficam no armazenamento local, separados pela conta. Em **Encerrar sessão local**, a extensão solicita a revogação da sua autorização da API.

## Operações

Depois da autorização pela API, o painel avançado mostra as quatro ações. Nas operações de encaminhamento, edição e automação, os seletores aparecem ao escolher a função.

- **Download em lote.** Abra o grupo ou canal no Telegram Web e escolha **Download em lote**. Confira a origem identificada, marque os tipos de mídia e clique em **Download** para escolher a pasta. O padrão consulta todo o histórico acessível da conversa. Se um tópico do Telegram Web A estiver aberto, a busca se limita a ele. Se o endereço não identificar a conversa, use **Escolher origem manualmente**. Use **Mais opções** para limitar o período. Para retomar, selecione a mesma pasta e os mesmos filtros. Arquivos com o tamanho esperado no destino são ignorados. Arquivos protegidos, temporários e pagos ficam fora da seleção.
- **Encaminhamento.** A origem precisa estar acessível e permitir encaminhamento. A conta precisa poder postar no destino. Revise até 100 mensagens e selecione se quer ocultar a autoria ou também as legendas. Um envio sem confirmação é bloqueado para revisão do destino antes de qualquer novo lote.
- **Editar links.** Revise até 300 mensagens por vez em um canal administrado. A troca preserva o texto visível e as entidades compatíveis. O backup local do último lote do canal permite restaurar o conteúdo. Se um post foi editado depois da revisão, a operação registra um conflito.
- **Automação.** Revise origem e destino, com ou sem uma troca exata de link. A regra começa nas próximas publicações. Enquanto o painel lateral estiver aberto, consulta novas mensagens e acompanha edições recentes das cópias. Pausar ou fechar o painel interrompe a execução. Para retomar depois de autorizar novamente, use a mesma origem, destino, tópicos e regra para recuperar o ponto salvo.

A extensão usa limites de consulta e respeita os pedidos de espera do Telegram. Mantenha o painel aberto e a conexão ativa durante a automação.

## Verificação

`npm test` cobre as regras de seleção, proteção, autorização, reescrita, restauração e reserva de envio. `npm run test:chrome` carrega o pacote em um perfil limpo e usa um transporte Telegram simulado para verificar as quatro operações. A autorização e as operações contra uma conta real são verificações separadas.
