# Telegram Sync para Chrome 0.3.2

Prévia para validar a conexão e as operações no Chrome antes da substituição da versão Windows. A extensão usa uma autorização própria do Telegram por QR.

## Instalar e conectar

1. Rode `npm ci` e `npm run build` ou extraia o pacote já compilado.
2. Em `chrome://extensions`, ative **Modo do desenvolvedor** e clique em **Carregar sem compactação**. Selecione a pasta que contém `manifest.json`.
3. Clique na extensão para abrir o painel lateral e o Telegram Web oficial. Use o botão **Obter API ID e API Hash** para abrir o portal do Telegram. Cole esses dados e a licença da Mousefy na extensão.
4. No Telegram do celular, abra **Configurações → Dispositivos → Conectar dispositivo** e escaneie o QR. Informe a verificação em duas etapas se solicitada.

O painel lateral mantém a chave de sessão, a licença e os dados de login em memória. Fechar ou recarregar o painel exige nova autorização. **Encerrar sessão local** solicita revogação ao Telegram. Confira sessões existentes em **Telegram → Dispositivos**.

A extensão fala com o Telegram pelos próprios servidores WebSocket. A Mousefy recebe apenas a licença e, após a autorização, o ID numérico da conta para conferir o vínculo e os limites do plano. O progresso da automação, os backups de edição e o histórico ficam no armazenamento local da extensão, separados pelo ID Telegram. A licença, o API Hash e a chave de sessão ficam fora desse armazenamento.

## Operações

O painel abre com quatro ações. Nas operações de encaminhamento, edição e automação, os seletores aparecem ao escolher a função.

- **Download em lote.** Abra o grupo ou canal no Telegram Web e escolha **Download em lote**. Confira a origem identificada, marque os tipos de mídia e clique em **Download** para escolher a pasta. O padrão consulta todo o histórico acessível da conversa. Se um tópico do Telegram Web A estiver aberto, a busca se limita a ele. Se o endereço não identificar a conversa, use **Escolher origem manualmente**. Use **Mais opções** para limitar o período. Para retomar, selecione a mesma pasta e os mesmos filtros. Arquivos com o tamanho esperado no destino são ignorados. Arquivos protegidos, temporários e pagos ficam fora da seleção.
- **Encaminhamento.** A origem precisa estar acessível e permitir encaminhamento. A conta precisa poder postar no destino. Revise até 100 mensagens e selecione se quer ocultar a autoria ou também as legendas. Um envio sem confirmação é bloqueado para revisão do destino antes de qualquer novo lote.
- **Editar links.** Revise até 300 mensagens por vez em um canal administrado. A troca preserva o texto visível e as entidades compatíveis. O backup local do último lote do canal permite restaurar o conteúdo. Se um post foi editado depois da revisão, a operação registra um conflito.
- **Automação.** Revise origem e destino, com ou sem uma troca exata de link. A regra começa nas próximas publicações. Enquanto o painel lateral estiver aberto, consulta novas mensagens e acompanha edições recentes das cópias. Pausar ou fechar o painel interrompe a execução. Para retomar depois de autorizar novamente, use a mesma origem, destino, tópicos e regra para recuperar o ponto salvo.

A extensão usa limites de consulta e respeita os pedidos de espera do Telegram. Mantenha o painel aberto e a conexão ativa durante a automação.

## Verificação

`npm test` cobre as regras de seleção, proteção, autorização, reescrita, restauração e reserva de envio. `npm run test:chrome` carrega o pacote em um perfil limpo e usa um transporte Telegram simulado para verificar as quatro operações. A autorização e as operações contra uma conta real são verificações separadas.
