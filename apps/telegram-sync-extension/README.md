# Telegram Sync para Chrome 0.5.0

## Download em lote

1. Carregue a pasta compilada em `chrome://extensions` com **Carregar sem compactação**. Para gerar o pacote, use `npm ci` e `npm run build`.
2. Abra o grupo, canal ou tópico no Telegram Web e clique em **Analisar conversa** na extensão. Na primeira vez, autorize sua conta com os dados da seção abaixo. Use a mesma conta nas duas abas.
3. Confira a origem e inicie a análise. Se o endereço não identificar um tópico de fórum, use **Escolher origem manualmente** e selecione a conversa e o tópico.
4. Quando a análise terminar, confira as quantidades, escolha os tipos e clique em **Iniciar download** para escolher a pasta.

A extensão consulta o histórico acessível pela API oficial do Telegram, sem rolar a conversa ou interagir com os controles do site. O download pega apenas os arquivos da análise já concluída. Mídias com proteção de conteúdo, temporárias ou pagas ficam de fora. Para retomar, escolha a mesma pasta e os mesmos filtros. Arquivos com o tamanho esperado no destino são ignorados.

## Funções avançadas

Abra **Conexão e ferramentas** para autorizar o download, encaminhar mensagens, editar links ou automatizar publicações. Informe a licença Mousefy, o telefone, o API ID e o API Hash obtidos em [my.telegram.org](https://my.telegram.org/apps). A autorização é feita pelo código que o Telegram envia e, se solicitada, pela senha de duas etapas.

A sessão da API, a licença e os dados de conexão ficam em memória no painel lateral. O progresso da automação, os backups e o histórico das operações avançadas ficam no armazenamento local, separados pela conta. Em **Encerrar sessão local**, a extensão solicita a revogação da sua autorização da API.

## Operações

Depois da autorização pela API, o painel avançado mostra as quatro ações. Nas operações de encaminhamento, edição e automação, os seletores aparecem ao escolher a função.

- **Download em lote.** Use **Mais opções** para limitar o período antes de analisar.
- **Encaminhamento.** A origem precisa estar acessível e permitir encaminhamento. A conta precisa poder postar no destino. Revise até 100 mensagens e selecione se quer ocultar a autoria ou também as legendas. Um envio sem confirmação é bloqueado para revisão do destino antes de qualquer novo lote.
- **Editar links.** Revise até 300 mensagens por vez em um canal administrado. A troca preserva o texto visível e as entidades compatíveis. O backup local do último lote do canal permite restaurar o conteúdo. Se um post foi editado depois da revisão, a operação registra um conflito.
- **Automação.** Revise origem e destino, com ou sem uma troca exata de link. A regra começa nas próximas publicações. Enquanto o painel lateral estiver aberto, consulta novas mensagens e acompanha edições recentes das cópias. Pausar ou fechar o painel interrompe a execução. Para retomar depois de autorizar novamente, use a mesma origem, destino, tópicos e regra para recuperar o ponto salvo.

A extensão usa limites de consulta e respeita os pedidos de espera do Telegram. Mantenha o painel aberto e a conexão ativa durante a automação.

## Verificação

`npm test` cobre as regras de seleção, proteção, autorização, reescrita, restauração e reserva de envio. `npm run test:chrome` carrega o pacote em um perfil limpo e usa um transporte Telegram simulado para verificar as quatro operações. A autorização e as operações contra uma conta real são verificações separadas.
