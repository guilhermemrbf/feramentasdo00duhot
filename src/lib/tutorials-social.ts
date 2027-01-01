const automatic = {
  title: "Primeiros passos no Automatic Post",
  intro: "Organize e acompanhe as publicações do Instagram no espaço de trabalho escolhido.",
  steps: [
    "Abra Contas conectadas e confirme o perfil profissional e a autorização Meta.",
    "Importe os Reels na biblioteca ou prepare Stories na área de publicação.",
    "Escolha o conteúdo, complete os horários e revise a programação antes de agendar.",
    "Acompanhe a fila e confira o histórico para confirmar a publicação.",
  ],
  tip: "Confira sempre a conta e o fuso horário do espaço de trabalho.",
};

export const socialGuides: Record<
  string,
  { title: string; intro: string; steps: string[]; tip: string }
> = {
  "/automacao-instagram": automatic,
  "/automacao-instagram?tab=dashboard": automatic,
  "/automacao-instagram?tab=alertas": {
    title: "Alertas e análises",
    intro: "Acompanhe os problemas e pendências da sua operação.",
    steps: [
      "Confirme o espaço de trabalho.",
      "Leia os alertas relacionados às contas e publicações.",
      "Acesse a conta, os resultados ou a fila pelo atalho correspondente e resolva a pendência.",
    ],
    tip: "Após corrigir uma autorização ou publicação, retorne aos alertas para verificar o estado.",
  },
  "/automacao-instagram?tab=analytics": {
    title: "Resultados do Instagram",
    intro: "Consulte as métricas disponíveis das contas profissionais conectadas.",
    steps: [
      "Escolha a conta que deseja analisar.",
      "Se solicitado, autorize as permissões de métricas na Meta.",
      "Confira os dados exibidos e use o período disponível para comparar o desempenho.",
    ],
    tip: "A disponibilidade e a atualização das métricas dependem da Meta.",
  },
  "/automacao-instagram?tab=top-posts": {
    title: "Melhores publicações",
    intro: "Veja as publicações com melhor desempenho nas contas da operação.",
    steps: [
      "Confirme o espaço e a conta que deseja estudar.",
      "Analise as publicações e métricas disponíveis na lista.",
      "Use os resultados para orientar as próximas escolhas de conteúdo.",
    ],
    tip: "Compare publicações com objetivos e períodos semelhantes.",
  },
  "/automacao-instagram?tab=fila": {
    title: "Agende Reels",
    intro: "Prepare um Reel individual ou um lote de vídeos em quatro etapas.",
    steps: [
      "Escolha a conta e os vídeos na biblioteca e defina a ordem do lote.",
      "Defina quantos Reels publicar por dia, a data inicial e os horários. A grade se repete nos dias seguintes até terminar os vídeos selecionados, sem repetir automaticamente os que já saíram.",
      "Use uma legenda e hashtags comuns ao lote ou personalize cada Reel. Configure as capas na revisão dos vídeos.",
      "Revise a prévia e confirme cada publicação. Acompanhe a fila de publicações.",
    ],
    tip: "Confira o perfil de destino, o fuso horário e a prévia de cada vídeo antes de confirmar.",
  },
  "/automacao-instagram?tab=stories": {
    title: "Prepare e agende Stories",
    intro: "Importe mídia, ajuste a edição e programe Stories na conta conectada.",
    steps: [
      "Selecione a conta de publicação e importe os arquivos ou escolha a biblioteca do Google Drive.",
      "Edite as mídias e configure as figurinhas e links necessários.",
      "Escolha o início e os horários. Revise a prévia e corrija os itens sinalizados.",
      "Confirme o agendamento e acompanhe as próximas publicações. Finalize na Meta os itens que exigem confirmação.",
    ],
    tip: "Stories sem figurinhas usam a conta conectada. Para enviar links pelo Mousefy Connect, autorize a extensão uma vez e mantenha a sessão da Meta ativa neste navegador. Aguarde a confirmação de agendamento.",
  },
  "/automacao-instagram?tab=loops": {
    title: "Repita uma programação",
    intro: "Configure uma programação recorrente para a conta escolhida.",
    steps: [
      "Escolha a conta e o conteúdo a repetir.",
      "Configure o intervalo oferecido e confira as condições da programação.",
      "Revise e salve. Consulte a seção Seus loops para acompanhar as recorrências.",
    ],
    tip: "Uma conta que já tem loop ativo exige atenção antes de configurar uma nova recorrência.",
  },
  "/automacao-instagram?tab=biblioteca": {
    title: "Biblioteca de Reels",
    intro: "Organize os vídeos que serão usados nas programações.",
    steps: [
      "Escolha a conta ou abra sua biblioteca de Reels.",
      "Importe os arquivos e organize as mídias em pastas, quando necessário.",
      "Confira os vídeos e use Agendar Reels para selecionar o conteúdo da próxima programação.",
    ],
    tip: "Mantenha os nomes e a ordem dos arquivos coerentes com a programação pretendida.",
  },
  "/automacao-instagram?tab=contas": {
    title: "Gerencie as contas conectadas",
    intro: "Confira os perfis usados na operação e o estado das conexões.",
    steps: [
      "Confira os perfis cadastrados no espaço de trabalho.",
      "Abra a conta desejada e verifique os detalhes da conexão.",
      "Use os atalhos para a biblioteca, Stories ou resultados. Para outro perfil, abra Conectar nova conta.",
    ],
    tip: "Se uma permissão estiver faltando, confira o aviso e refaça a autorização correspondente.",
  },
  "/automacao-instagram?tab=nova-conta": {
    title: "Conecte uma conta do Instagram",
    intro: "Siga o fluxo de configuração do app Meta e autorização da conta profissional.",
    steps: [
      "Abra o guia de conexão e siga as instruções de configuração do app Meta, se a operação ainda precisar dessa etapa.",
      "Escolha o método de autorização apresentado e entre na Meta com o perfil correto.",
      "Autorize as permissões necessárias e retorne ao Mousefy.",
      "Confira se o perfil aparece em Contas conectadas antes de usar a biblioteca ou programar Stories.",
    ],
    tip: "Mantenha as credenciais do app em sigilo e confirme as permissões na própria Meta.",
  },
  "/automacao-instagram?tab=perfis": {
    title: "Criador de contas",
    intro: "Planeje os elementos de identificação de um perfil antes de criá-lo no Instagram.",
    steps: [
      "Escolha de um a três perfis. Informe um assunto e gere sugestões com ou sem prefixo.",
      "Revise nome, foto, usuário e bio em cada ficha. Informe um e-mail próprio diferente para cada perfil e salve.",
      "Use os dados preparados para cadastrar o perfil no Instagram e retorne para conectá-lo à operação.",
    ],
    tip: "Confira a disponibilidade do nome de usuário no Instagram.",
  },
  "/automacao-instagram?tab=conteudo": {
    title: "Legendas e hashtags",
    intro: "Prepare o texto que acompanha seus Reels.",
    steps: [
      "Abra a área de conteúdo da operação.",
      "Preencha as legendas e hashtags que deseja utilizar.",
      "Ao montar o agendamento, revise a associação do texto com cada vídeo.",
    ],
    tip: "Confira se a chamada e a palavra-chave correspondem ao material oferecido no Reel.",
  },
  "/automacao-instagram?tab=publicacoes": {
    title: "Fila de publicações",
    intro: "Acompanhe os conteúdos programados e seus estados de publicação.",
    steps: [
      "Escolha a conta, quando houver filtro por perfil.",
      "Confira os conteúdos agendados e seus respectivos horários.",
      "Leia o estado de cada item e trate as pendências apresentadas antes de reprogramá-lo.",
    ],
    tip: "A presença na fila indica programação. Confira o histórico para confirmar a publicação.",
  },
  "/automacao-instagram?tab=historico": {
    title: "Histórico de publicações",
    intro: "Consulte os registros das publicações da operação.",
    steps: [
      "Confirme o espaço de trabalho e selecione a conta, se houver filtro.",
      "Consulte os registros e seus estados.",
      "Confira o retorno de cada item e use a fila para acompanhar o conteúdo ainda pendente.",
    ],
    tip: "Antes de repetir uma publicação, confirme se a tentativa anterior já foi concluída.",
  },
  "/automacao-instagram?tab=config": {
    title: "Configurações de publicação",
    intro: "Confira as configurações gerais e as condições de funcionamento da operação.",
    steps: [
      "Selecione o espaço de trabalho desejado.",
      "Revise as informações da operação e o estado da execução da automação.",
      "Confira os avisos de configuração e aplique as alterações disponíveis somente quando necessário.",
    ],
    tip: "Confira o fuso horário e o estado da automação antes de agendar conteúdos.",
  },
  "/manychat": {
    title: "Automatize o Direct",
    intro: "Entregue materiais por mensagem quando alguém comenta uma palavra-chave no Instagram.",
    steps: [
      "Escolha o espaço e conecte a conta do Instagram à automação do Direct.",
      "Crie uma regra, informe a palavra-chave exata e selecione a publicação ou o Reel agendado do Automatic Post.",
      "Edite a mensagem de abertura, o modo de entrega, os botões e os links. Confira a prévia do fluxo.",
      "Salve a regra e confirme seu estado. Acompanhe a atividade recente para verificar as respostas e entregas.",
    ],
    tip: "Use um link válido e confirme que a regra corresponde à publicação e à palavra anunciada no Reel.",
  },
  "/instagram-intelligence": {
    title: "Analise perfis do Instagram",
    intro: "Importe uma lista de perfis e acompanhe sua análise e classificação.",
    steps: [
      "Entre com a mesma conta do Mousefy.",
      "Cole um link ou @usuário por linha, com até 1.000 perfis distintos.",
      "Corrija as linhas inválidas indicadas. Os perfis duplicados são removidos.",
      "Clique em ANALISAR e acompanhe os resultados e o modelo de pontuação.",
    ],
    tip: "Use perfis pertinentes ao mesmo objetivo para interpretar melhor os resultados do ranking.",
  },
  "/instagram-intelligence?modo=revisao": {
    title: "Revise o lote de análise",
    intro: "Acompanhe os dados e o processamento do lote mais recente.",
    steps: [
      "Entre e carregue o lote de perfis.",
      "Confira o painel de dados e o andamento do processamento.",
      "Analise os estados dos perfis e os resultados do ranking à medida que forem apresentados.",
    ],
    tip: "Dados ainda em processamento podem mudar até a conclusão do lote.",
  },
};

const socialNetworks = {
  tiktok: {
    name: "TikTok",
    item: "vídeo",
    route: "TikTok",
    cover: "Escolha um quadro do vídeo para a capa.",
    visibility:
      "A publicação do TikTok permanece privada enquanto o aplicativo aguarda a auditoria da plataforma.",
  },
  youtube: {
    name: "YouTube Shorts",
    item: "Short",
    route: "YouTube Shorts",
    cover: "Se quiser, selecione uma capa JPEG durante a revisão. Prefira o formato vertical 9:16. Depois do processamento, confira no YouTube Studio se a miniatura foi aceita.",
    visibility:
      "Escolha se o Short será privado ou público. Marque também se o conteúdo foi criado para crianças.",
  },
} as const;

const socialSections = [
  "overview",
  "alerts",
  "results",
  "schedule",
  "queue",
  "history",
  "library",
  "accounts", "content", "settings",
] as const;

const socialSectionNames = {
  overview: "Visão geral",
  alerts: "Alertas e análises",
  results: "Resultados",
  schedule: "Agendamento",
  queue: "Fila de publicação",
  history: "Histórico",
  library: "Biblioteca",
  accounts: "Contas conectadas",
  content: "Legendas e hashtags", settings: "Configurações",
} as const;

for (const [provider, network] of Object.entries(socialNetworks)) {
  for (const section of socialSections) {
    const key = `/automacao-instagram?provider=${provider}&section=${section}`;
    const title = `${socialSectionNames[section]} · ${network.name}`;
    const steps =
      section === "content" ? ["Escolha a conta na qual quer reutilizar o texto.", "Escreva a legenda e as hashtags e salve neste navegador.", "No próximo planejamento, revise o padrão e ajuste cada vídeo antes de confirmar."] :
      section === "settings" ? ["Selecione a conta.", "Escolha quantos vídeos por dia e confira o intervalo entre horários.", "Salve neste navegador. A fila existente continua igual."] :
      section === "schedule"
        ? [
            `Selecione a conta, importe a pasta do Drive e escolha os ${network.item === "Short" ? "Shorts" : "vídeos"} da biblioteca.`,
            "Escreva legenda e hashtags comuns para o lote ou personalize cada vídeo. Revise a conta de destino e a prévia individual de cada publicação.",
            network.cover,
            "Em Dias e horários, defina quantos vídeos deseja programar por dia, a data inicial e os horários.",
            "A grade de horários escolhida se repete nos dias seguintes até terminar a seleção. Isso não repete automaticamente os vídeos publicados. Para programar o mesmo vídeo novamente, selecione-o na biblioteca, desmarque “Pular vídeos” em Legenda e capa e escolha outra data. A programação anterior será mantida.",
            `${network.visibility} Revise os detalhes, confirme cada publicação e acompanhe o resultado na fila.`,
          ]
        : section === "library"
          ? [
              "Selecione o perfil ou canal que vai receber os vídeos. Cada conta tem sua própria biblioteca.",
              "Importe a pasta do Google Drive na conta selecionada. Para usar a mesma pasta em outro perfil, troque de conta e importe de novo.",
              "Confira os nomes, as miniaturas e os arquivos disponíveis antes de selecionar o lote.",
              `Escolha um item para abrir a prévia original. No agendamento de ${network.name}, você revisa a legenda, os horários e as opções de publicação de cada ${network.item}.`,
            ]
          : section === "accounts"
            ? [
                `Selecione Conectar ${network.name} para abrir a autorização oficial do provedor.`,
                "Entre na sua própria conta do provedor e autorize a Mousefy na tela que abrir.",
                "Volte para Contas conectadas e confira o canal ou perfil antes de agendar.",
              ]
            : section === "queue" || section === "history"
              ? [
                  `Confira cada ${network.item}, a conta de destino, o horário e o estado mostrado na lista.`,
                  "Use a prévia para conferir o vídeo. Abra alertas ou histórico quando precisar investigar uma tentativa.",
                  "Antes de tentar novamente, confira no histórico se o provedor já confirmou a publicação.",
                ]
              : section === "results"
                ? [
                    "Escolha a conta conectada que deseja consultar.",
                    "Confira apenas os dados que o provedor disponibilizar para essa integração.",
                    "Use o histórico para confirmar publicações e seus estados.",
                  ]
                : section === "alerts"
                  ? [
                      "Confira qual conta e publicação aparecem no alerta.",
                      "Leia a causa e a orientação indicadas pela Mousefy antes de tentar novamente.",
                      "Se o provedor ainda não oferece aquela informação, confira a fila e o histórico para ver o estado confirmado.",
                    ]
                  : [
                      `Escolha a operação para ver um resumo dos ${network.name}.`,
                      "Confira a quantidade de itens da fila, os arquivos da biblioteca e as contas conectadas.",
                      "Abra cada seção lateral para agendar, conferir resultados e acompanhar o histórico.",
                    ];
    socialGuides[key] = {
      title,
      intro: `Use o Automatic Post para organizar seus próprios conteúdos no ${network.name}.`,
      steps,
      tip:
        section === "schedule"
          ? "Revise o destino, a prévia, o fuso horário e cada horário antes da confirmação."
          : section === "results"
            ? "A Mousefy não mostra métricas que o provedor não disponibiliza."
            : "Conecte somente uma conta que você controla e confira o estado antes de repetir uma ação.",
    };
  }
}
const setupGuide = {
  title: "Primeiros passos para conectar o Instagram",
  intro: "Prepare a operação e a autorização Meta antes de publicar.",
  steps: [
    "Escolha o espaço de trabalho da operação e abra Conectar nova conta.",
    "Siga as instruções do assistente para cadastrar e configurar o app Meta, caso ainda não esteja configurado.",
    "Autorize a conta profissional e as permissões indicadas no fluxo de conexão.",
    "Confira o perfil em Contas conectadas e abra a biblioteca ou a área de Stories para preparar o primeiro agendamento.",
  ],
  tip: "Use o aplicativo e o perfil corretos da operação e guarde as credenciais com segurança.",
};

socialGuides["/automacao-instagram?tab=setup"] = setupGuide;
socialGuides["/piloto-tiktok"] = socialGuides["/automacao-instagram?provider=tiktok&section=overview"];
