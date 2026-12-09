export type GuideArea = readonly [x: number, y: number, width: number, height: number];

export type GuideCapture = readonly [
  filename: string,
  alt: string,
  detail: string,
  focus: GuideArea,
];

export const META_APPS_URL = "https://developers.facebook.com/apps/";
export const META_CREATE_APP_URL = "https://developers.facebook.com/apps/creation/";
export const META_PERMISSIONS = [
  { value: "instagram_basic", label: "Identificar o perfil e consultar publicações" },
  {
    value: "instagram_content_publish",
    label: "Publicar no perfil autorizado (Reels e Stories sem figurinhas)",
  },
  { value: "instagram_manage_insights", label: "Ler métricas disponíveis no Instagram" },
] as const;

export const META_BUSINESS_SUITE_URL = "https://business.facebook.com/";
export const META_BUSINESS_SETTINGS_URL = "https://business.facebook.com/settings/";
export const META_PUBLISHING_DOC_URL =
  "https://developers.facebook.com/documentation/instagram-platform/content-publishing";
export const META_STORY_DOC_URL =
  "https://developers.facebook.com/documentation/instagram-platform/instagram-graph-api/reference/ig-user/media";
export const META_SUITE_GUIDE_URL =
  "https://pt-br.facebook.com/business/learn/lessons/introduction-meta-business-suite";
export const META_REVIEW_URL =
  "https://developers.facebook.com/docs/development/release/tech-providers/";

export const META_FEATURES = [
  {
    id: "reels",
    title: "Reels automáticos",
    status: "meta",
    detail:
      "Na etapa 4, mantenha instagram_basic e instagram_content_publish. Salve e autorize o @ correto na etapa 7. No Automatic Post, abra Agendar Reels, escolha a conta, os vídeos e os horários.",
  },
  {
    id: "stories",
    title: "Stories automáticos sem figurinhas",
    status: "meta",
    detail:
      "As mesmas duas permissões de publicação são necessárias: instagram_basic e instagram_content_publish. Use um perfil profissional compatível (se houver restrição para Criador, confira o perfil Comercial). Em Stories, importe as fotos ou vídeos e deixe as figurinhas e Amigos Próximos desativados para publicação automática.",
  },
  {
    id: "schedule",
    title: "Agendamento, Loops, histórico e cancelamento",
    status: "mousefy",
    detail:
      "Não existe uma permissão Meta separada para programar. A Mousefy controla a fila e envia o conteúdo na data escolhida. Confirme o fuso horário, a quantidade diária e a conta; mantenha a autorização válida. Confira o resultado no Histórico. Cancele pendências pelo agendamento correspondente.",
  },
  {
    id: "metrics",
    title: "Resultados e métricas do Instagram",
    status: "meta",
    detail:
      "Na etapa 4, inclua instagram_manage_insights. Salve a configuração e, se já conectou a conta antes, autorize novamente para conceder o acesso. Abra Resultados e verifique as métricas disponíveis para aquele perfil.",
  },
  {
    id: "drive",
    title: "Biblioteca de Reels e arquivos de Stories",
    status: "mousefy",
    detail:
      "O Google Drive não usa permissões da Meta. Na área de Reels ou Stories, conecte a pasta do Drive da conta selecionada e autorize o Google quando solicitado. Confira se as mídias foram importadas. Use vídeos compatíveis em Reels e fotos ou vídeos em Stories; mantenha pastas separadas.",
  },
  {
    id: "links",
    title: "Stories com link clicável",
    status: "business-suite",
    detail:
      "A API pública de publicação da Meta não aceita figurinhas de link. Não existe uma permissão de ativação no app Meta que resolva isso. A publicação automática com link pela Mousefy ainda não está integrada; hoje esses itens viram lembretes. O Business Suite permite programar com link pela interface oficial, se a conta tiver acesso à opção. Siga o guia abaixo.",
  },
  {
    id: "access",
    title: "Acesso à conta e revisão do aplicativo",
    status: "meta",
    detail:
      "Se o app estiver em desenvolvimento, confira os papéis e convites da etapa 7. Para autorizar perfis externos sem papel no app, a Meta pode exigir Acesso avançado, Revisão do app e verificação do negócio ou de acesso. Consulte Ações necessárias no painel. Conceda somente permissões que o Automatic Post realmente usa.",
  },
] as const;

export const META_STORY_SUITE_STEPS: readonly {
  title: string;
  detail: string;
  image?: GuideCapture;
}[] = [
  {
    title: "Abra seu Business Suite",
    detail:
      "Entre com o Facebook que administra a operação. Selecione o portfólio e o @ que deseja publicar. Em Configurações do negócio → Contas do Instagram (os nomes podem variar), confira se o perfil está vinculado e se você tem acesso para criar conteúdo. Se precisar, siga o fluxo oficial de adicionar a conta e autorize nela mesma.",
  },
  {
    title: "Crie um Story para o Instagram",
    detail:
      "Na página inicial ou no Planner, clique em Criar story. Em Compartilhar em, selecione apenas o Instagram correto. Clique em Adicionar foto/vídeo, carregue sua mídia e depois clique em Editar.",
    image: [
      "18-business-suite-editar",
      "Editor de Stories da Meta, botões Adicionar foto/vídeo e Editar",
      "Clique em Adicionar foto/vídeo e depois em Editar.",
      [77, 41, 14, 21],
    ],
  },
  {
    title: "Adicione o link clicável",
    detail:
      "No editor, abra Mais figurinhas → Link. Clique na figurinha inserida, preencha Link com o endereço HTTPS e, se quiser, o texto personalizado. Clique em Aplicar na figurinha e depois em Aplicar no editor. Confirme na prévia que o link aparece. Se a opção não existir nessa conta, não prometa publicação automática com link.",
    image: [
      "19-business-suite-link",
      "Prévia real de Story com a figurinha de link personalizada",
      "Exemplo com a figurinha de link aplicada; use seu próprio endereço.",
      [17, 57, 66, 34],
    ],
  },
  {
    title: "Programe e confirme a publicação",
    detail:
      "Selecione Programar, escolha data e hora e confira o fuso. Clique no botão azul Programar. Em Conteúdo → Stories → Programado, confirme a presença do item; depois do horário, confira Ativo e abra o Story no Instagram para testar o link. Se programar diretamente na Meta, gerencie ou cancele ali; não duplique o agendamento na Mousefy.",
    image: [
      "20-business-suite-programar",
      "Business Suite com horário do Instagram e botão Programar",
      "Escolha a data e hora e confirme no botão Programar. Os valores da imagem são apenas um exemplo.",
      [90, 83, 10, 13],
    ],
  },
];

export const META_CREDENTIAL_FIELDS = [
  {
    name: "appId",
    label: "ID do app Meta",
    detail:
      "Em Configurações do app → Básico, copie o número do campo ID do Aplicativo, na parte de cima à esquerda.",
    placeholder: "Cole o número do ID do Aplicativo",
    screenshot: "17-id-e-chave-do-aplicativo",
    alt: "Meta, Configurações do app, campo ID do Aplicativo",
    aspect: 1600 / 796,
    crop: [20, 8, 41, 20],
    focus: [22.8, 11.8, 16.6, 7.8],
  },
  {
    name: "configId",
    label: "ID da configuração do Login Unificado",
    detail:
      "Em API setup with Unified login → 1. Configure seu app, clique no ícone de copiar ao lado de Identificação da configuração.",
    placeholder: "Cole o número da Identificação da configuração",
    screenshot: "16-identificacao-da-configuracao",
    alt: "Meta, Login Unificado, ícone ao lado de Identificação da configuração",
    aspect: 1600 / 708,
    crop: [2, 14, 42, 17],
    focus: [30.34, 20.3, 2.2, 4.7],
  },
  {
    name: "appSecret",
    label: "Segredo do app",
    detail:
      "De volta à tela Básico, clique em Mostrar ao lado de Chave Secreta do Aplicativo. Se a Meta pedir sua senha, confirme lá. Copie a chave revelada.",
    placeholder: "Cole a chave revelada na Meta",
    screenshot: "17-id-e-chave-do-aplicativo",
    alt: "Meta, Configurações básicas, botão Mostrar ao lado da chave secreta",
    aspect: 1600 / 796,
    crop: [57, 8, 41, 20],
    focus: [89.1, 14.4, 6.1, 5.8],
  },
] as const;

export const CALLBACK_TARGETS = [
  { number: 1, area: [28.2, 70.4, 38.8, 6] },
  { number: 2, area: [88.6, 70.1, 5.8, 6.5] },
  { number: 3, area: [90.2, 63.4, 3.9, 4.6] },
] as const;

export type MetaGuideStep = {
  title: string;
  short: string;
  intro: string;
  instructions: readonly [action: string, detail: string][];
  expected: string;
  why: string;
  images: readonly GuideCapture[];
  problems: readonly [title: string, solution: string][];
};

export const metaGuide: readonly MetaGuideStep[] = [
  {
    title: "Crie o app na Meta",
    short: "Iniciar",
    intro:
      "O app Meta é o cadastro que identifica sua operação quando você autoriza o Instagram no Mousefy.",
    instructions: [
      [
        "Abra Meus apps",
        "Use o Facebook que administra os perfis da sua operação. Deixe o Mousefy aberto nesta aba para voltar ao guia.",
      ],
      [
        "Clique em Criar app",
        "Se a Meta pedir que você se cadastre como desenvolvedor, siga as instruções da Meta e volte para Meus apps.",
      ],
      [
        "Preencha o nome e o e-mail",
        "Em Nome do app, escolha um nome reconhecível, como “Publicações da Minha Loja”. Em Email de contato do app, informe um e-mail que você consegue acessar. Clique em Avançar.",
      ],
    ],
    expected: "A Meta abre a tela Casos de uso após você clicar em Avançar.",
    why: "O nome ajuda a reconhecer o aplicativo quando a Meta pedir autorização. O e-mail recebe avisos sobre esse app.",
    images: [
      [
        "01-criar-app",
        "Tela Criar um app, com os campos de nome e e-mail de contato",
        "Preencha os dois campos destacados e avance.",
        [20, 21, 60, 32],
      ],
    ],
    problems: [
      [
        "A lista está vazia",
        "Se este for seu primeiro app, a lista pode estar vazia. Procure Criar app ou abra a criação direta abaixo.",
      ],
      [
        "Estou na conta errada do Facebook",
        "Confira sua foto no canto superior da Meta. Troque para a conta que deve administrar o app e abra Meus apps novamente.",
      ],
    ],
  },
  {
    title: "Escolha o caso de uso e crie o app",
    short: "Caso de uso",
    intro: "O caso de uso diz à Meta que o app vai trabalhar com conteúdo do Instagram.",
    instructions: [
      [
        "Escolha Gerenciar mensagens e conteúdo no Instagram",
        "Na tela Casos de uso, encontre essa opção e marque a caixa da linha correspondente. Clique em Avançar.",
      ],
      [
        "Revise a etapa Empresa",
        "Se a Meta pedir um portfólio empresarial, selecione o da operação que controla o Instagram. O portfólio é o espaço do Meta Business que reúne seus perfis e permissões.",
      ],
      [
        "Confirme na Visão geral",
        "Leia os requisitos que a Meta apresentar. Confira novamente o caso de uso e clique em Criar aplicativo. Se a Meta pedir confirmação da senha do Facebook, conclua na própria Meta.",
      ],
    ],
    expected:
      "O painel da Meta abre com o nome do app que você acabou de criar e o menu Casos de uso.",
    why: "A escolha libera os controles de configuração do Instagram. A Meta pode exigir ações adicionais conforme a conta e os ativos que você quer usar.",
    images: [
      [
        "02-caso-de-uso",
        "Lista de casos de uso com Gerenciar mensagens e conteúdo no Instagram",
        "Marque a linha do Instagram.",
        [39, 38, 41, 12],
      ],
      [
        "04-visao-geral-criar",
        "Visão geral do app com o botão Criar aplicativo",
        "O botão Criar aplicativo fica no fim da revisão.",
        [69, 85, 11, 7],
      ],
    ],
    problems: [
      [
        "A opção do Instagram sumiu",
        "Volte à lista de casos de uso, limpe os filtros e procure por Instagram. Se o app já existe, abra Casos de uso e confira as opções compatíveis.",
      ],
      [
        "Meu portfólio não aparece",
        "Confira no Meta Business se seu Facebook administra o portfólio correto. Se a Meta pedir verificação para continuar, siga as ações indicadas no painel do seu app.",
      ],
    ],
  },
  {
    title: "Crie a configuração do login",
    short: "Login Unificado",
    intro: "Esta configuração controla a tela em que o Instagram pede autorização para o seu app.",
    instructions: [
      [
        "Abra a personalização do Instagram",
        "Dentro do app que você criou, vá a Casos de uso. Na opção do Instagram, clique em Personalizar.",
      ],
      [
        "Entre em API setup with Unified login",
        "É a seção de Login Unificado. Abra o quadro 1. Configure seu app e clique em Criar nova configuração.",
      ],
      [
        "Confirme em Criar do modelo",
        "A Meta abre uma revisão. Confira se a configuração inclui os ativos do Instagram e confirme no botão do modelo.",
      ],
    ],
    expected:
      "O quadro API do Instagram (login unificado) aparece com uma Identificação da configuração. Você vai copiar esse número na etapa 6.",
    why: "O ID da configuração identifica a configuração de login. Ele é um número diferente do ID do aplicativo.",
    images: [
      [
        "12-criar-configuracao",
        "Configuração do app com o botão Criar nova configuração",
        "Use o botão de criação dentro de Configure seu app.",
        [27, 44, 19, 8],
      ],
      [
        "13-criar-do-modelo",
        "Confirmação dos detalhes de login com o botão Criar do modelo",
        "Confirme no rodapé da janela.",
        [57, 87, 12, 9],
      ],
    ],
    problems: [
      [
        "Abriu outra página de login",
        "Volte a Casos de uso → Instagram → Personalizar. Use a opção que contém Unified login. Se ela não aparecer, confirme que está no app e no caso de uso criados na etapa anterior.",
      ],
      [
        "Já vejo uma identificação de configuração",
        "Se ela pertence ao mesmo app e aparece no quadro de Login Unificado do Instagram, você pode aproveitá-la e seguir para permissões.",
      ],
    ],
  },
  {
    title: "Confira as permissões do Instagram",
    short: "Permissões",
    intro: "Permissões são o que o app pode fazer depois que o dono do Instagram autoriza.",
    instructions: [
      [
        "Abra Prévia → Editar",
        "No quadro da configuração criada, abra Prévia. Clique em Editar e procure Editar permissões.",
      ],
      [
        "Confira acesso básico e publicação",
        "Mantenha as permissões obrigatórias da Meta. Use os termos abaixo para localizar instagram_basic e instagram_content_publish. São as permissões de conexão e publicação para Reels e Stories sem figurinhas. Confira ambas e salve.",
      ],
      [
        "Adicione métricas e salve",
        "Para acompanhar resultados no Mousefy, localize instagram_manage_insights, marque a opção e conclua em Salvar.",
      ],
    ],
    expected:
      "A configuração salva inclui acesso básico e publicação. Para acompanhar resultados, confirme também a permissão de métricas.",
    why: "Acesso básico identifica o perfil. Publicação permite enviar conteúdo. Métricas permitem consultar os resultados que a Meta disponibiliza. Agendamento é controlado pela Mousefy; figurinhas de link não têm permissão pública de publicação.",
    images: [
      [
        "14-editar-permissoes",
        "Janela Editar permissões com instagram_manage_insights marcada",
        "Use a busca da janela e confira a linha de métricas.",
        [11, 73, 70, 10],
      ],
    ],
    problems: [
      [
        "A permissão de publicação não está na lista",
        "Confira se você abriu a configuração de Login Unificado criada a partir do caso de uso do Instagram. Se a Meta sinalizar uma exigência, consulte Ações necessárias no painel do app.",
      ],
      [
        "A conta já conectou, mas as métricas não aparecem",
        "Salve a configuração com instagram_manage_insights e autorize o perfil novamente pela área de resultados. Aguarde a sincronização e confira o estado das métricas.",
      ],
    ],
  },
  {
    title: "Cadastre a URL de redirecionamento",
    short: "URL de retorno",
    intro:
      "A URL de retorno é o endereço que a Meta usa para trazer você de volta ao Mousefy depois da autorização.",
    instructions: [
      [
        "Copie o endereço desta etapa",
        "Clique em Copiar endereço no Mousefy. Use o valor mostrado nesta operação, incluindo https e o caminho inteiro.",
      ],
      [
        "Cole no campo Registrar um novo URL de redirecionamento",
        "Na Meta, volte a API setup with Unified login → 1. Configure seu app. Cole o endereço no campo de registro e clique em Salvar.",
      ],
      [
        "Selecione o endereço salvo",
        "No seletor logo acima do campo de registro, escolha a mesma URL. O campo URL de login, mais abaixo, é gerado pela Meta. A conexão começa pelo botão do Mousefy na última etapa.",
      ],
    ],
    expected: "O endereço exato copiado do Mousefy aparece selecionado na Meta.",
    why: "A Meta só envia a autorização para endereços cadastrados. Uma letra, barra ou domínio diferente pode impedir o retorno.",
    images: [
      [
        "15-url-de-redirecionamento",
        "Configuração do app com a URL de redirecionamento selecionada",
        "1. Cole no campo de registro. 2. Clique em Salvar. 3. Selecione o endereço recém-registrado.",
        [28, 68, 66, 9],
      ],
    ],
    problems: [
      [
        "URL inválida ou redirecionamento bloqueado",
        "Copie o endereço novamente pelo botão do Mousefy. Confira o protocolo, domínio, caminho e barras. Salve e selecione o endereço na mesma configuração cujo ID você vai copiar.",
      ],
      [
        "Copiar endereço falhou",
        "Selecione o endereço exibido no Mousefy e use Ctrl+C no Windows ou ⌘+C no Mac. No celular, toque e segure e escolha Copiar.",
      ],
    ],
  },
  {
    title: "Copie as três credenciais do seu app",
    short: "Validar o app",
    intro:
      "Abra o Mousefy e o mesmo app da Meta lado a lado. Copie um valor por vez e cole no campo com o nome correspondente.",
    instructions: [
      [
        "ID da configuração do Login Unificado",
        "Na Meta, abra o quadro API do Instagram (login unificado). Copie o número após Identificação da configuração e cole no campo ID da configuração do Login Unificado abaixo.",
      ],
      [
        "ID do app Meta",
        "No menu esquerdo da Meta, abra Configurações do app → Básico. Copie o número em ID do Aplicativo e cole no campo ID do app Meta.",
      ],
      [
        "Segredo do app",
        "Na mesma tela Básico, encontre Chave Secreta do Aplicativo e clique em Mostrar. Se solicitado, confirme sua senha na Meta. Copie a chave e cole diretamente no campo Segredo do app. Clique em Validar e salvar app.",
      ],
    ],
    expected:
      "Se a Meta aceitar o ID e o segredo, o Mousefy salva o app desta operação e abre a etapa de conexão do perfil.",
    why: "A chave confirma que o cadastro pertence ao app informado. O Mousefy guarda a chave cifrada. Mantenha o valor fora de prints, mensagens e tutoriais.",
    images: [
      [
        "16-identificacao-da-configuracao",
        "Quadro do Login Unificado com a identificação da configuração",
        "Copie a identificação no quadro do Login Unificado.",
        [3, 16, 41, 13],
      ],
      [
        "17-id-e-chave-do-aplicativo",
        "Configurações básicas com o ID e a chave oculta do aplicativo",
        "Em Básico, copie o ID à esquerda e revele a chave com Mostrar, à direita.",
        [22, 11, 74, 10],
      ],
    ],
    problems: [
      [
        "A Meta não aceitou o ID ou a chave",
        "Abra Configurações do app → Básico e copie os dois valores do mesmo app novamente. Nos campos de ID, cole apenas os números.",
      ],
      [
        "Qual ID eu devo usar?",
        "O ID do app está em Básico. O ID da configuração está no quadro do Login Unificado. A URL de login e os IDs de perfil, página ou conta de anúncios não entram neste formulário.",
      ],
    ],
  },
  {
    title: "Prepare a conta profissional do Instagram",
    short: "Conectar e conferir",
    intro: "Agora a autorização é feita pelo perfil do Instagram que você quer conectar.",
    instructions: [
      [
        "Confira o @ e o tipo de conta no Instagram",
        "Abra o Instagram. Se estiver em outro perfil, use Mais → Trocar de conta. Para um perfil pessoal, abra as configurações do Instagram, procure Tipo de conta e ferramentas e escolha Mudar para conta profissional. Selecione Criador ou Comercial.",
      ],
      [
        "Se o app está em desenvolvimento, libere o perfil",
        "Na Meta, abra Funções do app → Funções. Entre em Testadores → Adicionar pessoas → Testador do Instagram. Digite o @ correto e confirme.",
      ],
      [
        "Aceite o convite no Instagram",
        "Com esse mesmo @ aberto, entre em Apps e sites → Convites do testador e aceite o convite do seu app. Se a conta já tem acesso autorizado, vá direto para a conexão.",
      ],
      [
        "Autorize pelo botão do Mousefy",
        "Use o botão de conexão acima. Escolha o perfil correto na tela da Meta. Se aparecer Selecione os ativos do negócio para compartilhar, marque o perfil que quer conectar e confirme. Volte ao Mousefy e confira o @ em Contas conectadas.",
      ],
    ],
    expected:
      "Depois de autorizar, a tela Conta conectada aparece e o @ entra na lista da sua operação. Use Verificar conexão para recarregar essa lista.",
    why: "Salvar o aplicativo e autorizar um perfil são duas etapas. Quem pode autorizar depende das permissões e do modo do app na Meta.",
    images: [
      [
        "10-funcoes-testadores",
        "Funções do app com a aba Testadores e o botão Adicionar pessoas",
        "Em Funções, encontre Testadores e Adicionar pessoas.",
        [41, 55, 55, 9],
      ],
      [
        "11-testador-do-instagram",
        "Janela Adicionar pessoas com a opção Testador do Instagram",
        "Marque Testador do Instagram e confira o @ antes de enviar.",
        [31, 57, 36, 19],
      ],
    ],
    problems: [
      [
        "App not active ou aplicativo indisponível",
        "Confira qual app está aberto na Meta. Se estiver em desenvolvimento, veja em Funções se o @ correto recebeu o convite, aceite no Instagram e tente outra vez pelo Mousefy. Para perfis externos sem função, confira Publicar e Ações necessárias na Meta.",
      ],
      [
        "Invalid platform app ou solicitação inválida",
        "Confira se o caso de uso é o do Instagram, se a configuração é de Login Unificado e se o ID da configuração salvo no Mousefy pertence ao mesmo app. Volte às etapas 3, 5 e 6.",
      ],
      [
        "Autorizei, mas meu @ não aparece",
        "Volte à aba original, clique em Verificar conexão e confira se você selecionou o perfil correto na autorização. Se a lista continuar vazia, abra a conexão novamente.",
      ],
    ],
  },
];
