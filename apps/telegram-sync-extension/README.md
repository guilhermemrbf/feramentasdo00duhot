# Telegram Sync para Chrome

A extensão cria um ZIP com as mídias exportadas pelo Telegram Desktop. Selecione a pasta de exportação. O processamento é local e a extensão funciona sem licença Mousefy, telefone ou API.

1. No Telegram Desktop, abra o grupo ou canal e escolha **Exportar histórico da conversa** no menu da conversa.
2. Escolha as mídias, o período e o limite de tamanho na exportação.
3. Abra a extensão, selecione a pasta e confira a contagem por tipo.
4. Escolha **Salvar ZIP**. O arquivo é gravado diretamente no disco.

A extensão reúne as mídias que o Telegram incluiu na exportação. HTML e JSON da conversa ficam de fora. Encaminhamento, edição de links e automação ficam no Telegram Sync para Windows.

## Instalação e testes

Rode npm ci e npm run build nesta pasta. Em chrome://extensions, selecione **Carregar sem compactação** e escolha dist/chrome. Rode npm test e npm run test:chrome para verificar a geração de ZIP.
