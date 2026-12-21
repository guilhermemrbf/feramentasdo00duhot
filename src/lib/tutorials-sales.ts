export const salesGuides: Record<
  string,
  { title: string; intro: string; steps: string[]; tip: string }
> = {
  "/vendas": {
    title: "Como acompanhar suas vendas",
    intro:
      "O resumo reúne indicadores da operação, vendas e resultados de campanhas no mesmo painel.",
    steps: [
      "Conecte primeiro os gateways e as contas de anúncios em Integrações.",
      "Escolha o período e, se desejar, filtre por conta de anúncios ou campanha. Aplique os filtros para atualizar o resumo.",
      "Leia os indicadores da operação e confira as fontes de cada grupo de dados.",
      "Analise os rankings Vendas por Produto e Vendas por Campanha (UTM).",
      "Confira a evolução diária do faturamento para identificar mudanças ao longo do período.",
    ],
    tip: "Pedidos sem origem confirmada podem aparecer sem atribuição. Consulte Eventos e Rastreamento para investigar.",
  },
  "/vendas/conexoes": {
    title: "Como configurar as integrações",
    intro:
      "Esta área centraliza anúncios, webhooks, UTMs, pixels e a verificação dos recebimentos.",
    steps: [
      "Na aba Anúncios, conecte as contas autorizadas do Meta Ads ou Google Ads e selecione as contas desejadas.",
      "Em Webhooks, consulte as credenciais da sua integração e configure o recebimento no gateway compatível.",
      "Em UTMs, copie o modelo para Meta Ads e garanta que o checkout vincule o clique ao pedido enviado pelo webhook.",
      "Em Pixels, clique em Adicionar pixel, escolha Meta Ads ou Google Ads e preencha os dados solicitados da plataforma.",
      "Em Testes, envie um evento de teste pelo painel do gateway, clique em Atualizar status e abra Eventos para conferir o recebimento.",
    ],
    tip: "Os dados de autenticação e URLs de webhook devem ser compartilhados somente com os sistemas autorizados da sua operação.",
  },
  "/vendas/integracoes": {
    title: "Como conectar um gateway",
    intro:
      "A tela de Gateways conecta as plataformas de pagamentos para receber os eventos de venda no Mousefy.",
    steps: [
      "Localize o seu gateway na lista e abra a opção de conexão correspondente.",
      "Preencha as informações solicitadas e confirme a conexão.",
      "Copie a URL de webhook apresentada para a conexão e configure-a no painel do gateway seguindo as instruções disponíveis.",
      "Envie um evento de teste pelo gateway, abra Integrações > Testes e confira o histórico em Eventos.",
      "Revise as conexões ativas nesta tela e desative as que não usa mais.",
    ],
    tip: "Um gateway com conexão cadastrada ainda precisa enviar um evento aceito pelo Mousefy para confirmar a comunicação.",
  },
  "/vendas/rastreamento": {
    title: "Como descobrir a origem das vendas",
    intro:
      "O relatório de rastreamento ajuda a verificar valores recebidos e sua atribuição a campanhas ou anúncios.",
    steps: [
      "Abra Configurar integrações para conectar as fontes e configurar as UTMs antes da análise.",
      "Selecione o período de 7, 14 ou 30 dias.",
      "Alterne o detalhamento entre campanha e anúncio para analisar o nível desejado.",
      "Compare receita e demais indicadores de atribuição no relatório e examine as vendas sem campanha identificada.",
      "Atualize o relatório depois de validar um novo pedido ou corrigir o fluxo de atribuição.",
    ],
    tip: "O checkout precisa preservar a associação entre o clique e o identificador do pedido recebido pelo webhook.",
  },
  "/vendas/eventos": {
    title: "Como verificar eventos e qualidade",
    intro:
      "Consulte os eventos de compra da Meta, a cobertura dos parâmetros e o histórico de eventos recebidos dos gateways.",
    steps: [
      "Selecione o período da consulta.",
      "Em Tipo de evento, use Todos os tipos ou Purchase (Meta) para ler a qualidade e os envios de compras. Filtre por conta ou pixel quando quiser restringir a análise.",
      "Examine Qualidade dos eventos e veja quais parâmetros chegaram nos eventos de compra.",
      "No histórico do Pixel e da API de Conversões, confira data, pixel, valor e status dos últimos eventos.",
      "Escolha Venda aprovada, Estorno ou Contestação para examinar os recebimentos do gateway no histórico correspondente.",
    ],
    tip: "A cobertura dos parâmetros depende das informações realmente recebidas, e um status de teste recebido identifica um envio de teste.",
  },
  "/vendas/meta": {
    title: "Como analisar anúncios da Meta",
    intro:
      "O Hub Meta reúne contas, níveis de campanha, Páginas e informações de cobrança disponibilizadas pela plataforma.",
    steps: [
      "Na aba Contas, conecte um perfil do Facebook e autorize as contas de anúncios a consultar.",
      "Abra Campanhas, Conjuntos ou Anúncios conforme o nível que deseja analisar.",
      "Ajuste os filtros de conta, período, nome, situação e campanha quando estiverem disponíveis e aplique a seleção.",
      "Compare métricas como gasto, compras atribuídas, CPA, ROAS e receita Meta na tabela.",
      "Em Páginas, consulte as Páginas autorizadas. Em Cobrança, confira os valores disponíveis, as estimativas e as preferências de alertas.",
    ],
    tip: "As métricas atribuídas pela Meta e as vendas confirmadas pelo gateway representam fontes de dados diferentes.",
  },
  "/vendas/produtos": {
    title: "Como analisar produtos",
    intro: "Acompanhe as vendas aprovadas e o faturamento bruto de cada produto.",
    steps: [
      "Escolha o período no filtro acima do relatório.",
      "Leia o total de vendas aprovadas e o faturamento bruto no quadro Vendas pagas no período.",
      "Na tabela Vendas por produto, compare os resultados agrupados por nome de produto.",
      "Verifique se existem registros Sem produto informado e revise os dados recebidos do gateway se necessário.",
    ],
    tip: "A visão de produtos considera vendas aprovadas no período selecionado.",
  },
  "/vendas/pixels": {
    title: "Como criar e consultar backups de pixels",
    intro: "Organize os eventos por pixel e guarde as vendas dos produtos selecionados em backups.",
    steps: [
      "Crie um backup de pixel pelo botão de criação nesta tela.",
      "Dê um nome identificável ao backup e selecione os produtos que deseja incluir.",
      "Confirme a criação e consulte o backup na lista.",
      "Para importar eventos, clique em Importar eventos, escolha o Backup de destino e confirme a importação.",
    ],
    tip: "O cadastro de novos pixels de conversão fica na aba Pixels de Integrações. A opção Aquecer / transferir indica indisponibilidade no momento.",
  },
  "/vendas/despesas": {
    title: "Como registrar despesas da operação",
    intro: "Organize custos únicos e recorrentes para acompanhar os gastos do seu negócio.",
    steps: [
      "Abra a opção de adicionar despesa.",
      "Escolha Gasto único ou Gasto recorrente e informe os dados solicitados, incluindo categoria e valor.",
      "Salve e confira o registro na lista correspondente.",
      "Use a pesquisa, a categoria e o período para localizar gastos específicos e avaliar o total do período.",
      "Use o menu de opções do registro para consultar as ações de edição ou exclusão disponíveis.",
    ],
    tip: "Cadastre despesas recorrentes apenas quando representam pagamentos que de fato se repetem.",
  },
  "/vendas/taxas": {
    title: "Como organizar as taxas de venda",
    intro: "Cadastre regras de taxas para considerar os custos na análise financeira da operação.",
    steps: [
      "Consulte as regras ativas e as seções de tipos de taxa.",
      "Abra a opção de adicionar regra na seção apropriada.",
      "Informe os valores e os critérios de aplicação solicitados, como gateway ou produto quando disponíveis.",
      "Salve a regra e confirme que ela aparece entre as regras da área correspondente.",
      "Revise as regras quando a condição de cobrança mudar e use o menu de opções para alterar ou retirar regras existentes.",
    ],
    tip: "Confirme os percentuais e valores fixos no contrato ou painel da plataforma antes de cadastrar uma taxa.",
  },
  "/vendas/notificacoes": {
    title: "Como ativar notificações de vendas",
    intro: "Configure os avisos de vendas e a entrega de notificações neste dispositivo.",
    steps: [
      "Entre com sua conta e abra Notificações.",
      "Revise as preferências de aviso e habilite os eventos que deseja receber.",
      "Siga as orientações de ativação apresentadas para seu navegador e sistema operacional.",
      "Autorize as notificações quando o navegador solicitar permissão.",
      "Use a opção de teste, quando disponível, para verificar a entrega neste dispositivo.",
    ],
    tip: "Se o teste falhar, confira a permissão de notificações do navegador e do sistema operacional.",
  },
  "/traqueamento-avancado": {
    title: "Como começar com o traqueamento avançado",
    intro: "Conheça os recursos de atribuição de vendas, campanhas e conversões.",
    steps: [
      "Acesse sua conta Mousefy e abra o módulo de vendas.",
      "Em Integrações, autorize as contas de anúncios e conecte o gateway compatível.",
      "Configure as UTMs nos links de campanha e preserve a associação do clique com o pedido.",
      "Cadastre o pixel necessário para a medição de conversões e confira os recebimentos em Eventos.",
      "Acompanhe o resumo, o Hub Meta e Rastreamento para avaliar os resultados.",
    ],
    tip: "Quando o pedido não pode ser vinculado ao clique, a venda permanece sem atribuição confirmada.",
  },
  "/funil": {
    title: "Como montar um mapa de funil",
    intro:
      "Crie e organize visualmente os caminhos que levam os contatos de uma entrada a um resultado.",
    steps: [
      "Em Meus funis, clique em Criar funil ou selecione uma prévia para continuar um projeto existente. Você também pode usar Inserir código para importar um fluxo.",
      "Edite o nome e a descrição do projeto para registrar seu objetivo.",
      "Use as ferramentas do fluxo para adicionar Etapa, Texto, Imagem, Decisão ou Final no mapa.",
      "Selecione os elementos e edite suas informações, como nome, descrição, conteúdo e imagem conforme o tipo. Organize os elementos visualmente e conecte as etapas para representar a sequência.",
      "Selecione as conexões para editar os rótulos quando necessário. Use o zoom e os controles de navegação para revisar o percurso completo.",
      "Confira todas as saídas do funil e use Compartilhar fluxo para abrir as opções de compartilhamento.",
    ],
    tip: "Use decisões para representar caminhos distintos e dê nomes claros aos resultados finais, facilitando a revisão do mapa.",
  },
};
