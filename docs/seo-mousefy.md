# SEO e indexação da Mousefy

## Diagnóstico e implementação

A produção usa TanStack Start com React, renderização no servidor pelo Nitro e deploy Vercel. O domínio público observado é `https://mausehot.vercel.app`. Antes da mudança, a home entregava parte das tags sociais, a política tinha canonical, a assinatura tinha `noindex`, o HTTP já redirecionava para HTTPS e `robots.txt` e `sitemap.xml` devolviam 404. A landing pública já apresentava os produtos, enquanto as rotas operacionais dependiam da sessão.

A home, a política de privacidade e as três páginas comerciais compartilham a lista de indexação em `src/lib/public-seo.ts`. O servidor usa a mesma lista na política HTTP e no sitemap. A página inicial passa a conectar as três páginas comerciais por links com `href`. As páginas comerciais também se conectam entre si. O checkout e o aplicativo continuam nos endereços usados pelos clientes. Autenticação e autorização continuam a cargo dos controles da aplicação.

## Mapa de pesquisa e títulos

| Página | Intenção e prioridade | Consulta principal | Termos secundários |
| --- | --- | --- | --- |
| / | Navegação pela marca e avaliação da plataforma, alta | Mousefy automação de Instagram e traqueamento | Mouseify, Mousefy Instagram, plataforma de operação digital |
| /agendar-reels-instagram | Comercial, alta | agendar Reels no Instagram | automação de Reels, múltiplas contas Instagram, calendário de publicação, lembretes de Stories |
| /traqueamento-avancado | Comercial, alta | traqueamento de vendas | atribuição de vendas, rastreamento de UTMs, dashboard Meta Ads, pixel da Meta, API de Conversões, webhook de pagamento, monitoramento de cobrança |
| /planos | Transacional, alta | planos Mousefy | Mousefy preço, plano Free, limites Instagram e anúncios |
| /privacidade | Informativa e navegação, baixa | política de privacidade Mousefy | dados do Automatic Post, autorização Instagram |

A pesquisa qualitativa usou páginas públicas de concorrentes. A UTMify concentra atribuição e métricas de tráfego. O ScaleReels apresenta publicações programadas, vários perfis e guias específicos. O Metricool diferencia guias de agendamento da página de gestão de contas. A priorização acima usa aderência ao produto e proximidade da decisão de compra. Volume de busca, CPC e concorrência quantitativa ficam sem estimativa até haver dados verificáveis.

- [UTMify](https://utmify.com.br/)
- [ScaleReels e seus guias](https://scalereels.com.br/guias)
- [Metricool sobre agendamento de Reels](https://metricool.com/pt/programar-reels-no-instagram/)

Os títulos e as descrições oficiais por rota ficam no catálogo `src/lib/public-seo.ts`. A descrição de Stories deixa claro que o app prepara mídia e lembretes. Os preços vigentes são consultados na assinatura. Dados estruturados descrevem a aplicação, o site, o operador pela marca e as páginas. A marca não representa constituição de pessoa jurídica.

## Manutenção e verificação

1. Ao publicar uma página comercial nova, registre um caminho único e a copy em `publicPages`, aplique `publicPageHead()` na rota e adicione um link contextual. A lista gera o sitemap automaticamente. Use caminhos estáveis e verifique a resposta pública sem sessão.
2. Use canonical absoluto sem parâmetros. Links de campanha podem carregar UTMs normalmente. Rotas privadas e erros de HTML recebem `X-Robots-Tag: noindex`. O robots público restringe os endpoints, mantém assets rastreáveis e anuncia o sitemap. Ambientes alternativos têm `Disallow: /`.
3. No Search Console, use a propriedade de prefixo `https://mausehot.vercel.app/`. O arquivo de verificação publicado na raiz deve permanecer. Em um domínio próprio futuro, confirme a origem de produção, adicione uma propriedade de domínio usando o TXT fornecido pelo Google, migre canônicos e sitemap e revise os aliases preservando parâmetros.
4. Execute `npm test`, `npm run build` e `node tests/public-seo-browser.mjs` com Chrome e `playwright-core`. O teste de navegador cobre SSR sem JavaScript, HTTP e viewport. Use `SEO_BASELINE=1` para medir apenas a home. No Google, acompanhe Indexação, Inspeção de URL, Sitemaps, Desempenho e Core Web Vitals.
5. A cada quinzena, compare cliques, impressões, CTR e posição média por consulta e URL, com segmentação de Brasil e dispositivo. Valide as páginas indexadas e excluídas. Dados de experiência real dependem de amostra elegível. Registre a data de leitura e o tamanho da janela. Os testes em Chrome são de laboratório e não comprovam INP no percentil 75.

Na auditoria inicial de 1º de dezembro de 2026, três carregamentos da home em laboratório (393 px, CPU 4×, 3,2 Mbps, 80 ms) resultaram em LCP mediano de 4,60 s e CLS zero. A imagem principal ganhou seleção de 320 ou 640 pixels. A variante menor tem 12,8 kB, ante 45,2 kB da versão de 640 pixels. A imagem principal aparece sem a entrada que começava com opacidade zero. A logo nas páginas legais usa o WebP de 11,2 kB em lugar do PNG de 2,20 MB.

## Conteúdo orgânico

| Ordem | Conteúdo | Pergunta que precisa responder | Link comercial |
| --- | --- | --- | --- |
| 1 | Como agendar Reels no Instagram | Como conectar um perfil profissional, escolher o horário e verificar a publicação? | /agendar-reels-instagram |
| 2 | Como rastrear vendas com UTMs | Como nomear a campanha e conferir um pedido vinculado ou sem origem? | /traqueamento-avancado |
| 3 | Como organizar Stories em várias contas | Quais etapas ficam no painel e quais são finalizadas no Instagram? | /agendar-reels-instagram |
| 4 | Pixel e API de Conversões | Onde autorizar o dataset e verificar um evento de teste? | /traqueamento-avancado |
| 5 | Gasto, saldo e cobrança Meta Ads | Como interpretar o valor devido, teto de gasto e previsão no painel? | /traqueamento-avancado |
| 6 | Qual plano usar para sua operação | Como comparar as cotas com os perfis e contas de anúncios da equipe? | /planos |

Publique um guia por vez. Valide cada passo na interface, use capturas sanitizadas e inclua a data de revisão. Agrupe tópicos no mesmo guia enquanto responderem à mesma intenção. Use consultas reais do Search Console para decidir quando expandir. Os guias da tabela são pauta editorial.

## Backlinks

1. Priorize um estudo de caso com um gestor de tráfego ou operador de conteúdo que possa mostrar um teste reproduzível. Peça autorização para publicar os números e proponha que o parceiro referencie a metodologia na própria publicação.
2. Depois de validar as integrações, proponha um guia conjunto à equipe da gateway. O artigo deve demonstrar configuração e verificação de eventos com documentação oficial e exemplos de teste. Só apresente a integração como homologada quando houver evidência.
3. Publique tutoriais nos canais próprios e ofereça os materiais a comunidades e curadorias relevantes. Um diretório só entra na lista se tiver curadoria, conteúdo útil e regras públicas de inclusão. Acompanhe a URL de origem, a página de destino e a data em que o link foi observado. Nenhum backlink foi adquirido nesta entrega.

## Referências de manutenção

- [Guia SEO e boas práticas](https://developers.google.com/search/docs/fundamentals/seo-starter-guide)
- [Sitemaps](https://developers.google.com/search/docs/crawling-indexing/sitemaps/build-sitemap)
- [Robots.txt](https://developers.google.com/search/docs/crawling-indexing/robots/intro)
- [Noindex](https://developers.google.com/search/docs/crawling-indexing/block-indexing)
- [Canonical](https://developers.google.com/search/docs/crawling-indexing/consolidate-duplicate-urls)
- [SEO para JavaScript](https://developers.google.com/search/docs/crawling-indexing/javascript/javascript-seo-basics)
- [Core Web Vitals](https://developers.google.com/search/docs/appearance/core-web-vitals)
- [Dados estruturados](https://developers.google.com/search/docs/appearance/structured-data/intro-structured-data)
- [Políticas contra spam](https://developers.google.com/search/docs/essentials/spam-policies)
- [Verificação de propriedade](https://support.google.com/webmasters/answer/9008080)
