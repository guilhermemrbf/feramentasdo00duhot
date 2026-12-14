# Mousefy Telegram Downloader 2.0

Proposta para aprovação em 14/12/2026. A viabilidade da leitura completa ainda precisa ser demonstrada no Chrome.

## Experiência

O usuário abre um grupo, canal ou tópico no Telegram Web e clica na extensão. Um painel lateral do Chrome na mesma aba identifica a conversa e começa a contar as mídias disponíveis. Ao terminar, o usuário escolhe onde salvar o ZIP. Sem exportação prévia, instalação do Sync, segundo login ou seleção repetida da conversa.

Exemplo de tela com valores ilustrativos

    Mousefy Telegram Downloader
    Biblioteca › Aulas
    120 fotos · 38 vídeos · 2 documentos
    [ Baixar 160 mídias em ZIP ]
    [ Cancelar ]

Durante a leitura mostrar contagem crescente, sem porcentagem fictícia. Durante a gravação mostrar concluídos, total e falhas. No final informar quantos arquivos foram salvos, ignorados e falharam. A interface usa a marca da Mousefy e linguagem simples.

## Alternativas e decisão

- O usuário escolheu uma extensão independente integrada à aba do Telegram Web. Reaproveita a conversa já aberta. Depende da interface oferecida por cada cliente WebA e WebK.
- Integrar ao Telegram Sync facilitaria a paginação pela API, mas exigiria o aplicativo Windows.
- Um cliente Telegram próprio na extensão exigiria outra autorização. A importação de uma pasta exportada no Desktop, usada na versão 1, exigiria trabalho manual. Nenhum desses caminhos será ativado como alternativa silenciosa.

## Limites de acesso

Manifest V3 com activeTab, scripting e sidePanel. Abrir o painel após clique e associá-lo à aba de origem. Restringir à página principal HTTPS de web.telegram.org nas rotas /a/ e /k/. Na prova inicial, usar o DOM e os controles de download disponibilizados ao usuário. Não depender de funções internas privadas do cliente. Nenhuma leitura de cookies, chaves de sessão, bancos de autenticação ou tráfego privado do cliente. Sem servidor Mousefy para mídias ou dados de conversa. Sem permissões permanentes sobre todos os sites. Usar apenas mídias com acesso e salvamento permitidos, inclusive em conversas privadas autorizadas. Excluir chats pessoais, conteúdo protegido, temporário ou de visualização única. Se não for possível confirmar a permissão, não baixar.

## Prova de viabilidade antes de substituir a versão 1

Em conversas de teste autorizadas, examinar separadamente WebA e WebK. Verificar se a interface permite identificar conta, conversa, tópico, mensagens e álbuns de forma estável, carregar páginas antigas e novas, reconhecer limites reais do histórico, distinguir proteção e acessar arquivos originais permitidos em blocos. Testar inclusive começando no meio da conversa. A existência de uma miniatura, um intervalo sem novas mensagens ou o fim de uma tela virtualizada não provam cobertura. Se faltar qualquer capacidade necessária, interromper o modo afetado, manter o pacote publicado e apresentar a limitação antes de mudar arquitetura ou exigir login.

## Leitura e gravação

- Fixar a origem ao clicar e a última mensagem do recorte ao iniciar a leitura. Revalidar antes de cada operação. Troca de conta, conversa ou tópico, navegação, fechamento, perda de acesso ou cancelamento interrompem a tarefa. Não juntar duas origens.
- Grupo ou canal inteiro inclui todo o histórico acessível. Tópico aberto limita a leitura ao próprio tópico, inclusive Geral. Se a visão for ambígua, pedir ao usuário para abrir a origem desejada. Distinguir tópicos de comentários e buscas.
- Percorrer o intervalo em ambas as direções necessárias até comprovar os limites. Manter só um índice local de referências e metadados. Deduplicar por conversa, mensagem e posição no álbum. Preservar envios distintos com o mesmo nome. Incluir fotos, vídeos, vídeos circulares, animações, áudios, voz, figurinhas e documentos. Não incluir texto, avatares, miniaturas ou prévias de links.
- Um lote por aba. O usuário mantém a aba aberta. Gravar localmente um arquivo por vez em fluxo, com ZIP64 quando necessário, usando zip.js e o seletor de arquivo do Chrome no painel da extensão após gesto explícito. Confirmar no teste a escrita pelo painel e a transferência em blocos com controle de fluxo entre aba e painel. A página não recebe acesso ao destino. Usar pastas por tipo, nomes seguros e identificadores únicos. Não montar o ZIP inteiro em RAM.
- Respeitar esperas do Telegram. Retentativas limitadas para falhas transitórias. Se a leitura não chegar ao fim, indicar incompleto e permitir nova tentativa. Na gravação, abortar o arquivo provisório em falha de escrita, arquivo truncado, cancelamento ou perda de contexto. Nunca sobrescrever um ZIP existente sem confirmação. Só indicar sucesso após fechar o ZIP e conferir as contagens. Não prometer retomada após fechar o navegador nesta versão.

Uma mídia permitida que continue indisponível depois das tentativas invalida o lote. Descartar o ZIP provisório, identificar o item e oferecer nova tentativa. Mídia explicitamente protegida fica fora do lote desde a leitura, com aviso. Não marcar uma falha de identificação como restrição confirmada.

## Entrega e aceite

Reaproveitar apps/telegram-downloader-extension e a rota /telegram-downloader. Substituir o fluxo antigo na nova versão somente após validar. Manter Telegram Sync, contas, planos e banco inalterados. Atualizar pacote, catálogo, página de download e instruções juntos após os testes. Se apenas uma versão web ou um tipo de conversa passar, manter o resultado como piloto e pedir aprovação antes de publicar com suporte parcial.

Testes automatizados de paginação, identidade, tópico Geral e outros, álbuns, duplicatas, nomes maliciosos, proteção, falhas, cancelamento e ZIP extraível. Validar no Chrome com históricos conhecidos de mais de uma página, mídias acima e abaixo da posição inicial, grupo privado autorizado, canal, dois tópicos, nomes iguais e arquivos grandes. Comparar arquivos extraídos com os originais de teste por tamanho e hash. Verificar bloqueio de conteúdo protegido, troca de conversa, falta de espaço, sessão expirada e rede interrompida. Testes simulados não substituem a validação real de cada cliente.

## Referências

[Clientes Telegram](https://telegram.org/apps) · [Tópicos](https://core.telegram.org/api/forum) · [Proteção de mensagens](https://core.telegram.org/constructor/message) · [Acesso temporário no Chrome](https://developer.chrome.com/docs/extensions/develop/concepts/activeTab) · [Gravação local](https://developer.chrome.com/docs/capabilities/web-apis/file-system-access)
