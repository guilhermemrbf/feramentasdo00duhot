# Telegram Sync Desktop 0.15.0

Aplicativo Windows com três ferramentas para editar links, automatizar publicações e clonar o histórico de canais e grupos administrados pela conta. Sessão, backups e histórico local são preservados.

## Primeiro teste

1. Conecte a conta por telefone ou QR Code.
2. Na aba **Clonar canal**, carregue as listas e escolha origem e destino próprios, diferentes. Prefira um destino vazio.
3. Revise e confirme **Clonar histórico completo**. Acompanhe o progresso e o histórico.
4. Confira o resultado no Telegram; retome tarefas pausadas sem repetir mensagens já confirmadas.

## Licença Mousefy

Na página **Telegram Sync** do Mousefy, copie a licença para o aplicativo Windows e clique em **Ativar licença**. Uma sessão já salva é vinculada ao ativar, sem descartar os backups. Uma sessão nova ocupa uma vaga após a confirmação do login. Gerencie as vagas na mesma página do Mousefy.

O aplicativo verifica uma assinatura ativa ou acesso de administrador na ativação, conexão e uso do editor. A verificação envia a licença e, quando aplicável, o identificador numérico da conta. Credenciais do Telegram e backups ficam no computador.

## Usar e atualizar

Feche a versão anterior, extraia o ZIP e abra `TelegramSync.exe`. O executável não requer Python. Conta e backups permanecem em `%LOCALAPPDATA%/00duHot/TelegramSync`; não exclua essa pasta durante a atualização.

1. Conecte sua conta no aplicativo, se necessário.
2. Escolha um canal que você administra e informe o novo destino HTTPS.
3. Clique **Analisar canal** para preparar uma prévia sem editar o Telegram.
4. Confira o resultado e confirme **Aplicar nos posts pendentes**.

Troca os destinos clicáveis de links ocultos e URLs por extenso, preservando texto visível, linhas, formatação UTF-16 e mídias existentes. Não baixa nem republica arquivos de mídia. Menções e links em botões não são alterados. A conta precisa ser dona do canal ou administradora com permissão para editar mensagens; as permissões são verificadas antes das alterações.

A prévia cobre todos os posts elegíveis da análise. Seleção e filtros servem para conferência, sem reduzir silenciosamente o lote aplicado. Mudar o canal, destino ou opções invalida a aplicação até preparar uma nova prévia. Durante a edição, indicadores e progresso são atualizados na mesma janela. Uma pausa interrompe as próximas edições; um pedido já aceito pelo Telegram pode concluir.

## Backups e recuperação

Textos e entidades originais ficam nas tabelas locais `edit_batches`/`edit_items`. Antes de editar ou restaurar, o programa relê o post; alterações posteriores são preservadas como conflitos. Retomar compara o estado remoto, evitando repetir uma edição já aceita após uma resposta incerta. FloodWait é respeitado e a espera pode ser interrompida. O relatório CSV exclui sessões, credenciais e corpos completos das mensagens.

Credenciais persistidas usam Windows DPAPI. Código de login e senha de duas etapas não persistem. A sessão fica neste Windows. A segurança também depende do dispositivo e do usuário Windows.

## Clonagem de histórico

A operação captura o último ID disponível na confirmação e copia mensagens em ordem cronológica, sem seleção manual de IDs. Usa a transferência nativa MTProto, preservando textos, entidades de links, mídias, legendas e agrupamento de álbuns compatíveis. O destino exige administração e direito de publicação. Conteúdo protegido, pago, expirável ou incompatível não é copiado; confira os registros. Membros, reações, datas originais, configuração do canal, tópicos e respostas encadeadas não são clonados como estrutura. Não é sincronização de posts futuros. Envios incertos não são repetidos automaticamente; o histórico local evita repetir a mesma rota. A antiga automação periódica é desativada e regras existentes pausadas sem exclusão.

## Executar e empacotar

Windows 10/11 x64 com Python 3.12 e Tcl/Tk: `python -m pip install -r requirements.txt`, depois `python main.py`. Para gerar o executável, execute `./build.ps1` ou o workflow **Telegram Sync Windows** no GitHub Actions do repositório público. O fluxo roda os testes, verifica a interface, empacota com PyInstaller e testa o executável, publicando ZIP e SHA-256 como pré-lançamento. O workflow não executa em repositórios privados para evitar consumo faturável.

Validação: `python -m unittest discover -s tests -v`. Testes usam dados e transporte simulados; os testes Windows incluem Tk e DPAPI. Nenhuma conta real é usada no CI. O executável não inclui assinatura digital comercial.

Automação de publicações
Escolha os canais autorizados, o intervalo e os formatos. O primeiro envio ocorre após o intervalo. O app precisa permanecer aberto. Ao reabrir, retome a automação manualmente. Confira os envios incertos antes de continuar. O filtro compara texto, formatação e identificadores de mídia. Ele não compara semelhança visual. Grupos com tópicos e conteúdo protegido ficam de fora. A automação preserva legendas, links e álbuns compatíveis e usa a opção nativa de ocultar o autor.

Editor de links 0.15.0: identifica recusas específicas do Telegram, mostra o total de alterações confirmadas e verifica novamente mensagens já modificadas. Não contorna permissões de edição nem republica mensagens.

## Build local para macOS

Em um Mac com Python 3.12 e Tcl/Tk, execute na pasta deste aplicativo

```sh
python3.12 -m venv .venv-build
.venv-build/bin/python -m pip install -r requirements-build.txt
.venv-build/bin/python build_macos.py
```

No Mac, os dados ficam em `~/Library/Application Support/Mousefy/TelegramSync`. A sessão e a licença são cifradas com Fernet. A chave fica nas Chaves do macOS. Se o acesso for recusado, o aplicativo interrompe a operação. Para mudar do Windows para o Mac, ative a licença e faça login no Mac.

Execute o build em uma sessão gráfica com as Chaves desbloqueadas. O teste do executável abre a interface com dados fictícios, cria uma chave de teste isolada e a apaga em seguida.

O script gera `dist/TelegramSync.app`, o ZIP identificado pela arquitetura do Python e o arquivo SHA-256. Não inclui assinatura de distribuição ou notarização. A execução nativa no Mac ainda precisa de validação.
