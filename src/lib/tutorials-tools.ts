export const toolGuides: Record<
  string,
  { title: string; intro: string; steps: string[]; tip: string }
> = {
  "/criar-pagina": {
    title: "Criar Tela Privacy",
    intro:
      "Prepare dois prompts para criar e revisar uma página de perfil em uma ferramenta de IA.",
    steps: [
      "Informe os links HTTPS da foto de perfil e da foto de capa.",
      "Preencha o nome, o @ e a descrição do perfil. Você pode salvar um rascunho local para continuar depois.",
      "Gere os prompts e copie o Prompt 1 — Principal para sua ferramenta de IA.",
      "Quando a IA concluir a primeira versão, envie o Prompt 2 — Revisão na mesma conversa.",
    ],
    tip: "Confira a descrição antes de gerar. O texto informado será usado exatamente como foi escrito.",
  },
  "/email-temporario": {
    title: "Correio Temporário",
    intro: "Use uma caixa descartável para receber e-mails temporários.",
    steps: [
      "Abra a página do Correio Temporário e selecione Abrir caixa de entrada, quando disponível.",
      "Use o endereço disponibilizado pelo serviço para receber uma mensagem temporária.",
      "Volte à caixa de entrada para conferir as mensagens recebidas.",
    ],
    tip: "A caixa tem exclusão automática. Use seu e-mail permanente para mensagens ou acessos que precisará recuperar futuramente.",
  },
  "/fazenda-de-celulares": {
    title: "Fazenda de Celulares",
    intro: "Visualize e controle aparelhos próprios conectados por USB no aplicativo para Windows.",
    steps: [
      "Baixe o instalador para Windows 10 ou 11 de 64 bits e abra o aplicativo.",
      "Para Android, ative a depuração USB e disponibilize Android SDK Platform-Tools no Windows.",
      "Para iPhone, confira os requisitos de sistema e ative o Modo de Desenvolvedor.",
      "Conecte o aparelho por USB, autorize a conexão no dispositivo e escolha-o no aplicativo.",
    ],
    tip: "Se o Android não aparecer, verifique a autorização de depuração e a instalação do Platform-Tools.",
  },
  "/gerar-preview": {
    title: "Gerar Preview",
    intro: "Produza uma nova versão de suas mídias com desfoque ou efeito pixelado.",
    steps: [
      "Escolha Prévia de foto ou Prévia de vídeo e arraste seus arquivos para a área de seleção.",
      "Escolha o desfoque ou o efeito pixelado e ajuste a intensidade entre os três níveis disponíveis.",
      "Inicie o processamento dos arquivos selecionados e aguarde a conclusão.",
      "Confira o resultado e baixe cada arquivo processado.",
    ],
    tip: "O efeito cobre todo o quadro e, em vídeos, toda a duração. Mantenha a página aberta durante o processamento.",
  },
  "/hot-profiles": {
    title: "Hot Profiles",
    intro:
      "Organize seus projetos em perfis de navegador ou Android e abra o ambiente pelo painel de contas.",
    steps: [
      "Na área de contas da Automação Instagram, escolha o modo Meu computador ou Nuvem.",
      "No modo local, conecte seu computador pelo conector e mantenha-o aberto. Na nuvem, confira os recursos disponíveis no painel.",
      "Selecione Novo perfil, escolha o tipo de ambiente e configure os dados necessários ao seu projeto.",
      "Inicie o perfil e abra a sessão para acessar o ambiente. Encerre a sessão quando terminar.",
    ],
    tip: "Sessões na nuvem têm limite de 30 minutos e fechar a página não encerra o ambiente. O Android na nuvem é temporário.",
  },
  "/image-links": {
    title: "Image Links",
    intro: "Hospede imagens e vídeos e obtenha links públicos para compartilhar.",
    steps: [
      "Arraste imagens ou vídeos autorizados para o painel ou selecione vários arquivos do computador.",
      "Acompanhe a fila e o progresso do envio ao Cloudinary.",
      "Escolha o formato de link desejado e copie o link individual ou todos os links concluídos.",
      "Se precisar, abra o arquivo pelo link ou exporte a lista de links.",
    ],
    tip: "Os arquivos hospedados são públicos. Limpar a lista da ferramenta não exclui arquivos do Cloudinary.",
  },
  "/limpar-metadados": {
    title: "Limpar Metadados",
    intro:
      "Gere versões de suas próprias fotos e vídeos sem os metadados incorporados compatíveis com a ferramenta.",
    steps: [
      "Escolha Fotos ou Vídeos e selecione seus arquivos.",
      "Inicie a limpeza dos arquivos selecionados e aguarde o processamento local.",
      "Confira a conclusão de cada item e verifique eventuais erros de formato.",
      "Baixe as versões processadas para o computador.",
    ],
    tip: "Guarde os originais. Arquivos que o navegador não consegue decodificar são recusados pelo processamento.",
  },
  "/mouse-hot-downloader": {
    title: "Mousefy Downloader",
    intro:
      "Instale a extensão no computador para baixar fotos e vídeos que você tem autorização para utilizar.",
    steps: [
      "Baixe o pacote correspondente ao seu navegador. Para Chromium, extraia o ZIP em uma pasta fixa.",
      "No Chromium, abra a página de extensões, habilite o Modo do desenvolvedor e carregue sem compactação a pasta com manifest.json. No Firefox, siga as instruções do pacote correspondente.",
      "Recarregue um perfil do Instagram ou TikTok, abra Ver mídias e marque os arquivos desejados.",
      "Clique em Baixar seleção e localize os arquivos em Downloads → Mouse Hot.",
    ],
    tip: "Se já houver uma versão anterior instalada, desative-a antes de carregar a nova versão.",
  },
  "/otimizar-criativos": {
    title: "Otimizar Criativos",
    intro: "Aplique seu nome ou a identidade visual de sua marca a fotos e vídeos.",
    steps: [
      "Escolha Personalizar foto ou Personalizar vídeo e selecione seus criativos.",
      "Adicione um overlay PNG/WebP transparente ou informe o texto da sua marca.",
      "Escolha a posição e ajuste a opacidade do overlay. Inicie o processamento e confira a prévia.",
      "Baixe as versões concluídas. Fotos são reexportadas em WEBP e vídeos em WEBM.",
    ],
    tip: "O overlay aparece em todos os quadros dos vídeos, que preservam o áudio quando disponível. Guarde os criativos originais.",
  },
  "/telegram-sync": {
    title: "Telegram Sync",
    intro:
      "Analise e edite links de publicações dos canais que você administra usando o aplicativo Windows.",
    steps: [
      "Em Licença Mousefy, selecione Gerar código da licença se for o primeiro acesso. Guarde o código em local seguro. Gerar outro substitui o anterior.",
      "Baixe e extraia o ZIP, execute TelegramSync.exe e informe o código da licença Mousefy.",
      "Obtenha o API ID e API Hash em my.telegram.org e conecte sua própria conta no aplicativo.",
      "Em Editar links, escolha um canal que você administra, informe o novo endereço HTTPS e clique em Analisar canal.",
      "Abra Conferir prévia para avaliar as diferenças. Ao confirmar Aplicar nos posts pendentes, todos os posts pendentes da análise serão editados.",
      "Acompanhe o resultado na Visão geral. Consulte análises anteriores para exportar relatórios ou restaurar textos elegíveis.",
    ],
    tip: "Mantenha o aplicativo aberto e preserve a pasta de dados local. Ela contém os backups das análises e dos textos originais.",
  },
};
