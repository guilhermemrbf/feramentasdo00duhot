import type { LucideIcon } from "lucide-react";

const tones: Record<string, string> = {
  dashboard: "blue",
  alertas: "rose",
  analytics: "jade",
  "top-posts": "gold",
  fila: "rose",
  stories: "violet",
  loops: "blue",
  biblioteca: "violet",
  contas: "blue",
  "nova-conta": "instagram",
  perfis: "jade",
  conteudo: "gold",
  publicacoes: "blue",
  historico: "jade",
  config: "slate",
  "/painel": "blue",
  "/automacao-instagram": "instagram",
  "/vendas": "jade",
  "/vendas/meta": "blue",
  "/vendas/pixels": "violet",
  "/vendas/eventos": "rose",
  "/vendas/produtos": "gold",
  "/vendas/taxas": "slate",
  "/vendas/despesas": "rose",
  "/vendas/rastreamento": "blue",
  "/vendas/conexoes": "jade",
  "/vendas/integracoes": "violet",
  "/vendas/notificacoes": "gold",
  "/ferramentas": "blue",
  "/assinatura": "jade",
  indicacoes: "gold",
  "/conector-mcp": "violet",
  "/tutoriais": "gold",
  "/configuracoes": "slate",
  "/aprovacoes": "violet",
  controlHub: "slate",
  incogniton: "violet",
  telegram: "blue",
  images: "violet",
  downloader: "jade",
  intelligence: "violet",
  pages: "blue",
  metadata: "slate",
  creatives: "rose",
  preview: "gold",
  social: "instagram",
  manychat: "violet",
  sales: "jade",
  funnels: "gold",
  profiles: "blue",
  tempMail: "rose",
};

export function NavIcon({
  name,
  icon: Icon,
  size = "normal",
}: {
  name: string;
  icon: LucideIcon;
  size?: "small" | "normal" | "large";
}) {
  return (
    <span
      aria-hidden="true"
      data-tone={tones[name] ?? "blue"}
      data-size={size}
      className="mousefy-nav-icon"
    >
      {name === "stories" || name === "fila" ? (
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          {name === "stories" ? (
            <>
              <circle
                cx="12"
                cy="12"
                r="9.5"
                strokeDasharray="27 3 7 3 7 3 7 3"
                transform="rotate(-52 12 12)"
              />
              <path d="M12 8.5v7M8.5 12h7" />
            </>
          ) : (
            <>
              <rect x="2.5" y="3" width="19" height="18" rx="5" />
              <path d="M3 9h18M8 3l3.5 6M15 3l3.5 6" />
              <path d="M10 12v6l5-3z" strokeWidth="1.3" fill="currentColor" />
            </>
          )}
        </svg>
      ) : (
        <Icon strokeWidth={2.1} />
      )}
    </span>
  );
}
