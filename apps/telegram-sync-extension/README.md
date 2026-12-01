# Telegram Sync para Chrome

Prévia técnica do fluxo de conexão e da consulta de grupos e canais e do download individual de mídias recentes de até 50 MB. A versão Windows continua sendo a versão de operação.

## Instalar a prévia

1. Rode `npm ci` e `npm run build` nesta pasta ou extraia o pacote já compilado.
2. Abra `chrome://extensions`, ative **Modo do desenvolvedor** e selecione **Carregar sem compactação**. Escolha a pasta que contém `manifest.json`.
3. Abra a extensão. Use a licença da Mousefy e o seu API ID e API Hash obtidos em [my.telegram.org](https://my.telegram.org/apps).
4. Escaneie o QR no Telegram do celular em **Configurações → Dispositivos**. Se a conta usar verificação em duas etapas, informe a senha na solicitação de autorização.
5. A lista consulta até 100 diálogos e exibe somente os grupos e canais encontrados. Para revogar a autorização ao sair, use **Encerrar sessão local** ou **Telegram → Dispositivos**.

A prévia mantém a sessão e os dados de conexão em memória na janela da extensão, sem persistência no perfil. Fechar a janela exige nova autorização. A extensão fala diretamente com os servidores WebSocket do Telegram e verifica a licença com a Mousefy. A Mousefy recebe o código da licença e o ID da conta. API Hash, senha de duas etapas e chave de sessão ficam fora desse pedido.

## Migração

A troca do Windows pela extensão depende de validar, em Chrome e em uma conta de teste, os caminhos de tópicos, download e retomada, encaminhamento com revisão, edição e restauração de links, relatórios e automação com recuperação após suspensão do navegador. Os testes existentes do desktop são a referência para paridade.
