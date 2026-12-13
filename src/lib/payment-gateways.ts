export const recommendedGateway = "syncpay";
export const signedProviders = ["atenaspay", "tichupay", "gothampay", "marcha"] as const;
export type SignedProvider = (typeof signedProviders)[number];
export const lookupProviders = ["tribopay", "atomopay"] as const;
export const nativeProviders = [...signedProviders, ...lookupProviders] as const;
export type NativeProvider = (typeof nativeProviders)[number];
export function isLookupProvider(value: string): value is (typeof lookupProviders)[number] {
  return lookupProviders.some((id) => id === value);
}
export function isNativeProvider(value: string): value is NativeProvider {
  return isSignedProvider(value) || isLookupProvider(value);
}
export const nativeNames = {
  marcha: "Marcha",
  tribopay: "TriboPay",
  atomopay: "AtomoPay",
  atenaspay: "Atenas Pay",
  tichupay: "TichuPay",
  gothampay: "GothamPay",
} as const;

export type Gateway = { id: string; name: string; docs?: string; description: string };
const pending = (
  id: string,
  name: string,
  docs?: string,
  description = "Estamos verificando os requisitos para receber vendas desta plataforma.",
): Gateway => ({ id, name, docs, description });
const postback = "Pix com consulta da transação no fornecedor.";
const pix = "Pix com confirmação assinada. Somente pagamentos em reais.";
export const paymentGateways: Gateway[] = [
  pending("monkpay", "MonkPay"),
  pending("nexuswallet", "Nexus Wallet"),
  pending("atenaspay", nativeNames.atenaspay, "https://atenaspay.com.br/docs/webhook-payment", pix),
  pending("tichupay", nativeNames.tichupay, "https://tichupay.com/docs/webhook-payment", pix),
  pending("gothampay", nativeNames.gothampay, "https://gothampay.com.br/docs/webhook-payment", pix),
  pending(
    "finxpay",
    "FinxPay",
    undefined,
    "Falta confirmar se a plataforma encontrada é a que processa seu Pix.",
  ),
  pending("clavepay", "ClavePay"),
  pending(
    "pushinpay",
    "PushinPay",
    "https://app.theneo.io/pushinpay/pix/pix/criar-pix",
    "Pix. Falta validar os campos das notificações de pagamento e estorno.",
  ),
  pending("vpay", "VPay", undefined, "O fornecedor libera a documentação mediante solicitação."),
  pending(
    "oasyfy",
    "Oasyfy",
    undefined,
    "A área de integrações exige acesso ao painel do fornecedor.",
  ),
  pending(
    "vizzionpay",
    "VizzionPay",
    undefined,
    "Falta confirmar o formato dos avisos e como verificar cada pagamento.",
  ),
  pending(
    "sigilopay",
    "SigiloPay",
    undefined,
    "A API Pix é divulgada pelo fornecedor. Falta validar o retorno de cada venda.",
  ),
  pending("onix", "ONIX"),
  pending("marcha", nativeNames.marcha, "https://docs.somosmarcha.com/webhooks/eventos", pix),
  pending("paradise", "Paradise", undefined, "Precisamos confirmar a identidade do fornecedor."),
  pending(
    "hoopay",
    "HooPay",
    "https://api.hoopay.com.br/docs/spec",
    "A especificação consultada não confirmou a assinatura dos eventos.",
  ),
  pending(
    "amplopay",
    "AmploPay",
    undefined,
    "A plataforma oferece webhooks. Falta validar como conferir a origem dos avisos.",
  ),
  pending("tribopay", "TriboPay", "https://docs.tribopay.com.br/", postback),
  pending("atomopay", "AtomoPay", "https://docs.atomopay.com.br/", postback),
  pending("atomopay-v2", "AtomoPay v2", undefined, "Aguardando documentação própria da versão 2."),
  pending("cifra", "Cifra"),
];

export function isSignedProvider(value: string): value is SignedProvider {
  return signedProviders.some((id) => id === value);
}
