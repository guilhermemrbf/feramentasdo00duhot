import { AppWindow, ArrowUpRight, Download } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";

const summary =
  "Use um perfil de navegador por cliente e mantenha os logins separados, mesmo ao trabalhar com várias contas ao mesmo tempo.";
const features = [
  [
    "Perfis independentes",
    "Cada perfil guarda seus próprios cookies e dados de navegação. Você pode abrir duas contas do mesmo serviço em janelas separadas.",
  ],
  [
    "Trabalho em equipe",
    "Compartilhe perfis com colaboradores, defina quem pode acessá-los e acompanhe a atividade da equipe.",
  ],
  [
    "Automação",
    "O sincronizador repete ações em várias janelas. A API permite integrar os perfis a rotinas próprias.",
  ],
  [
    "Configuração de rede",
    "Gerencie proxies e ajuste as preferências de localização de cada ambiente.",
  ],
  [
    "Privacidade e diagnóstico",
    "Confira quais dados do navegador ficam visíveis para os sites e teste a configuração de cada perfil.",
  ],
  [
    "Outros recursos",
    "O Incogniton também oferece assistente de IA, gerenciamento de cookies e suporte a conteúdo protegido com Widevine.",
  ],
];
const normalize = (text: string) =>
  text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
const searchable = normalize(
  [
    "Incogniton iCogniton App parceiro Ambientes navegador Windows macOS download baixar",
    summary,
    ...features.flat(),
  ].join(" "),
);
export function matchesIncogniton(query: string) {
  return normalize(query)
    .trim()
    .split(/\s+/)
    .every((term) => searchable.includes(term));
}

function DownloadLink() {
  return (
    <a
      className="workspace-feature-open"
      href="https://incogniton.com/pt-br/download-incogniton/"
      target="_blank"
      rel="noopener noreferrer"
      aria-label="Baixar Incogniton no site oficial em nova aba"
    >
      <Download size={16} aria-hidden /> Baixar Incogniton
    </a>
  );
}

export function IncognitonPartner() {
  return (
    <li>
      <article className="workspace-feature" aria-labelledby="partner-incogniton">
        <div className="workspace-feature-brand flex-wrap">
          <span className="workspace-feature-icon">
            <AppWindow size={19} aria-hidden />
          </span>
          <h3 id="partner-incogniton">Incogniton</h3>
          <span className="ml-auto rounded-full border border-border bg-muted px-2 py-1 text-xs font-medium">
            App parceiro
          </span>
        </div>
        <p className="workspace-feature-description">{summary}</p>
        <div className="mt-auto flex flex-wrap items-center gap-x-4 gap-y-1">
          <DownloadLink />
          <Dialog>
            <DialogTrigger className="min-h-11 text-sm font-medium underline underline-offset-4">
              Ver funções
            </DialogTrigger>
            <DialogContent className="max-h-[85dvh] overflow-y-auto">
              <DialogHeader>
                <DialogTitle>Como funciona o Incogniton</DialogTitle>
                <DialogDescription>
                  É um navegador externo para Windows e macOS. Por exemplo, você pode abrir o
                  Instagram de dois clientes lado a lado sem precisar sair de uma conta para entrar
                  na outra.
                </DialogDescription>
              </DialogHeader>
              <dl className="space-y-3">
                {features.map(([title, body]) => (
                  <div key={title}>
                    <dt className="text-sm font-semibold">{title}</dt>
                    <dd className="mt-1 text-sm leading-relaxed text-muted-foreground">{body}</dd>
                  </div>
                ))}
              </dl>
              <p className="border-t border-border pt-3 text-sm text-muted-foreground">
                Alguns recursos dependem do plano do Incogniton. A instalação é separada e não
                conecta suas contas da Mousefy automaticamente.
              </p>
              <div className="flex flex-wrap items-center gap-x-4">
                <DownloadLink />
                <a
                  href="https://incogniton.com/features/"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-11 items-center gap-1 text-sm underline underline-offset-4"
                >
                  Todas as funções <ArrowUpRight size={15} aria-hidden />
                </a>
              </div>
            </DialogContent>
          </Dialog>
        </div>
      </article>
    </li>
  );
}
