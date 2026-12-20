# Mousefy — compatibilidade para o lançamento

## Evidência local em Windows

| Navegador | Connect | Downloader | Telegram Downloader |
|---|---|---|---|
| Chrome 159, Edge 159, Brave 159 e Chromium 158 | Lote de demonstração e consulta | Painel | Pasta e ZIP conferido |
| Opera e Opera GX, motor 159 | Lote de demonstração e consulta | Painel | Arquivo avulso e ZIP conferido |
| Firefox 159 de teste | Consulta local | MP4 de teste | Solicitação de ZIP |

A seleção de pasta inteira excedeu o tempo do teste no Opera e no GX. Use Escolher mídias avulsas. No Chrome houve também testes locais de captura e download. Os ensaios usam perfis isolados e dados de demonstração. Não validam redes sociais ao vivo, logins reais ou publicação.

## Repetir

1. Com as dependências do projeto disponíveis, rode `node tools/browser-packages.mjs` e depois `npm test`.
2. Defina PLAYWRIGHT_ROOT com a pasta que contém o package.json da instalação do Playwright. Execute node tools/test-chromium.mjs com chrome, msedge ou chromium como argumento. Para brave, opera ou gx, defina também BROWSER_BIN com o caminho do executável específico.
3. Defina FIREFOX_BIN com o caminho do Firefox com suporte BiDi e rode node tools/test-firefox.mjs. Para um teste manual, abra about:debugging#/runtime/this-firefox e carregue o ZIP temporário do Firefox. A instalação permanente requer [assinatura da Mozilla](https://extensionworkshop.com/documentation/publish/).
4. Antes de liberar outro navegador, repita o teste de painel, conexão, download, permissões e reinício. Confira o site real com uma conta de teste.

## Pendências

- Vivaldi e demais navegadores não ensaiados precisam de validação própria.
- Safari tem fontes em dist/extensions/safari-source após a geração. Converter, conferir as APIs, assinar e testar no Mac seguindo a [documentação da Apple](https://developer.apple.com/safari/extensions/).
- Em macOS, seguir os READMEs de apps/hot-profiles-desktop, apps/telegram-sync-desktop e apps/iphone-mirror. Validar instalação, Keychain, navegador e ADB em hardware real antes de distribuir.
- [Login com Apple](apple-login.md) permanece desligado até a configuração do provedor e o teste OAuth real.
