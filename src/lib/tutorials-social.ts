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
      "Escolha a conta e os vídeos na biblioteca. Defina a ordem desejada.",
      "Preencha as legendas e configure a capa. Revise o conteúdo de cada vídeo.",
      "Escolha dias e horários, considerando o fuso da operação.",
      "Revise os itens da prévia e confirme o agendamento. Acompanhe a fila de publicações.",
    ],
    tip: "Revise cada vídeo, legenda e horário antes da confirmação final, especialmente em lotes.",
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
