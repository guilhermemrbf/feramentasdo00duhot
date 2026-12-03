# Mousefy Telegram Downloader

Extensão independente para o Chrome. Selecione a pasta de uma exportação do Telegram Desktop, filtre por tipo e salve uma mídia ou um ZIP com a seleção. A extensão opera em arquivos locais escolhidos pelo usuário.

## Gerar o pacote

Na pasta da extensão, execute npm ci, npm run build, npm test e npm run test:chrome. O build gera a pasta dist/chrome e o ZIP em dist. A página da Mousefy usa o ZIP de distribuição em src/lib/tool-packages.
