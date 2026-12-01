import { BRAND_MARK, BRAND_NAME } from "./brand.ts";

export const productionOrigin = "https://mausehot.vercel.app";
export const socialImage = "/brand/social-mousefy.jpg";
export const publicPages = {
  "/": {
    title: "Automação de Instagram e Traqueamento | Mousefy",
    description:
      "Agende Reels para vários perfis, organize Stories e acompanhe vendas, campanhas de anúncios e UTMs na Mousefy.",
    label: "Início",
  },
  "/agendar-reels-instagram": {
    title: "Agendar Reels e gerenciar contas do Instagram | Mousefy",
    description:
      "Programe Reels em contas profissionais do Instagram, organize a fila de publicação e prepare Stories com lembretes no Automatic Post.",
    label: "Agendar Reels no Instagram",
  },
  "/traqueamento-avancado": {
    title: "Traqueamento de vendas, UTMs e Meta Ads | Mousefy",
    description:
      "Acompanhe vendas e investimento em anúncios. Conecte Meta Ads, Google Ads e gateways de pagamento e confira a atribuição por campanha e UTM.",
    label: "Traqueamento avançado de vendas",
  },
  "/planos": {
    title: "Planos Mousefy para Instagram, tráfego pago e Telegram",
    description:
      "Compare o plano Free e os planos Essencial, Crescimento, Pro e Escala pelo número de contas de Instagram, anúncios e Telegram.",
    label: "Planos e preços",
  },
  "/privacidade": {
    title: "Política de privacidade do Automatic Post | Mousefy",
    description:
      "Entenda quais dados o Automatic Post utiliza na integração com o Instagram, como o acesso é protegido e como exercer seus direitos.",
    label: "Privacidade",
  },
} as const;

type PublicPath = keyof typeof publicPages;

export function indexablePage(pathname: string) {
  return Object.hasOwn(publicPages, pathname);
}

export function sitemapXml(origin: string) {
  const urls = Object.keys(publicPages).map((path) => `  <url><loc>${origin}${path}</loc></url>`);
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ...urls,
    "</urlset>",
    "",
  ].join("\n");
}

export function robotsText(origin: string | null) {
  return origin
    ? `User-agent: *\nDisallow: /api/\nDisallow: /_serverFn/\n\nSitemap: ${origin}/sitemap.xml\n`
    : "User-agent: *\nDisallow: /\n";
}

export function publicPageHead(path: PublicPath, origin = productionOrigin) {
  const { title, description, label } = publicPages[path];
  const url = origin + path;
  const image = origin + socialImage;
  const organization = origin + "/#mousefy";
  const website = origin + "/#site";
  const schema =
    path === "/"
      ? [
          {
            "@type": "Organization",
            "@id": organization,
            name: BRAND_NAME,
            url,
            logo: origin + BRAND_MARK,
          },
          {
            "@type": "WebSite",
            "@id": website,
            name: BRAND_NAME,
            url,
            publisher: { "@id": organization },
            inLanguage: "pt-BR",
          },
          {
            "@type": "SoftwareApplication",
            name: BRAND_NAME,
            url,
            operatingSystem: "Web",
            applicationCategory: "BusinessApplication",
            description,
            publisher: { "@id": organization },
          },
        ]
      : [
          {
            "@type": "WebPage",
            name: title,
            description,
            url,
            inLanguage: "pt-BR",
            isPartOf: { "@id": website },
          },
          {
            "@type": "BreadcrumbList",
            itemListElement: [
              { "@type": "ListItem", position: 1, name: "Início", item: origin + "/" },
              { "@type": "ListItem", position: 2, name: label, item: url },
            ],
          },
        ];

  return {
    links: [{ rel: "canonical", href: url }],
    meta: [
      { title },
      { name: "description", content: description },
      { property: "og:type", content: "website" },
      { property: "og:title", content: title },
      { property: "og:description", content: description },
      { property: "og:locale", content: "pt_BR" },
      { property: "og:site_name", content: BRAND_NAME },
      { property: "og:url", content: url },
      { property: "og:image", content: image },
      { property: "og:image:width", content: "1200" },
      { property: "og:image:height", content: "630" },
      {
        property: "og:image:alt",
        content: "Mousefy. Automação de Instagram e traqueamento de vendas.",
      },
      { name: "twitter:card", content: "summary_large_image" },
    ],
    scripts: [
      {
        type: "application/ld+json",
        children: JSON.stringify({ "@context": "https://schema.org", "@graph": schema }),
      },
    ],
  };
}
