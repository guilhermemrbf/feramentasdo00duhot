export const recommendedGateway = "syncpay";
export const signedProviders = ["atenaspay", "tichupay", "gothampay"] as const;
export type SignedProvider = (typeof signedProviders)[number];
export const signedNames = {
  atenaspay: "Atenas Pay",
  tichupay: "TichuPay",
  gothampay: "GothamPay",
} as const;

export type Gateway = { id: string; name: string; docs?: string; description: string };
const pending = (
  id: string,
  name: string,
  docs?: string,
  description = "Aguardando o contrato oficial de eventos e autenticação.",
): Gateway => ({ id, name, docs, description });
const postback = "O postback está documentado. Falta confirmar a autenticação de origem.";
const pix = "Pix com confirmação assinada. Somente pagamentos em reais.";
export const paymentGateways: Gateway[] = [
  pending("monkpay", "MonkPay"),
  pending("nexuswallet", "Nexus Wallet"),
  pending("atenaspay", signedNames.atenaspay, "https://atenaspay.com.br/docs/webhook-payment", pix),
  pending("tichupay", signedNames.tichupay, "https://tichupay.com/docs/webhook-payment", pix),
  pending("gothampay", signedNames.gothampay, "https://gothampay.com.br/docs/webhook-payment", pix),
  pending("finxpay", "FinxPay"),
  pending("clavepay", "ClavePay"),
  pending(
    "pushinpay",
    "PushinPay",
    "https://app.theneo.io/pushinpay/pix/pix/criar-pix",
    "Pix. Falta validar como confirmar o pagamento e o estorno.",
  ),
  pending("vpay", "VPay"),
  pending("oasyfy", "Oasyfy"),
  pending("vizzionpay", "VizzionPay"),
  pending("sigilopay", "SigiloPay"),
  pending("onix", "ONIX"),
  pending("marcha", "Marcha"),
  pending("paradise", "Paradise", undefined, "Precisamos confirmar a identidade do fornecedor."),
  pending(
    "hoopay",
    "HooPay",
    "https://api.hoopay.com.br/docs/spec",
    "A especificação consultada não confirmou a assinatura dos eventos.",
  ),
  pending("amplopay", "AmploPay"),
  pending("tribopay", "TriboPay", "https://docs.tribopay.com.br/", postback),
  pending("atomopay", "AtomoPay", "https://docs.atomopay.com.br/", postback),
  pending("atomopay-v2", "AtomoPay v2", undefined, "Aguardando documentação própria da versão 2."),
  pending("cifra", "Cifra"),
];

export function isSignedProvider(value: string): value is SignedProvider {
  return signedProviders.some((id) => id === value);
}
