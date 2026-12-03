import { useEffect, useState, type ReactNode } from "react";
import { CheckCircle2, ExternalLink } from "lucide-react";
import {
  INSTAGRAM_PREPARATION_LOGIN_URL,
  INSTAGRAM_PROFESSIONAL_SETUP_URL,
  readInstagramConnectStep,
  writeInstagramConnectStep,
  type InstagramConnectStep,
} from "@/lib/instagram-connect-steps";

// Etapas oficiais da Meta enquanto o app está em desenvolvimento: só contas liberadas como
// testadoras conseguem autorizar. O Mousefy apenas guia; as ações na Meta/Instagram são do usuário.
export const META_APP_ROLES_URL =
  "https://developers.facebook.com/apps/2201393490722211/roles/roles/?business_id=1498873732174939";
export const INSTAGRAM_TESTER_INVITES_URL = "https://www.instagram.com/accounts/manage_access/";
export function resetInstagramConnectWizard(workspaceId: string, step: 0 | 1 = 0) {
  writeInstagramConnectStep(undefined, workspaceId, step);
}

const STEP_TITLES = [
  "Preparar o perfil no Instagram",
  "Configurar acesso na Meta",
  "Aceitar convite",
  "Conectar ao Mousefy",
];

export function InstagramAccountTutorial({ expanded = false }: { expanded?: boolean }) {
  return (
    <details
      open={expanded ? true : undefined}
      className="rounded-lg border border-border bg-card px-4 py-3 text-sm"
    >
      <summary className="cursor-pointer font-semibold">
        Tutorial: como conectar outra conta
      </summary>
      <p className="mt-2 text-muted-foreground">
        Siga estes passos para adicionar um perfil a uma operação que já tem um app Meta
        configurado.
      </p>
      <ol className="mt-4 space-y-4 text-muted-foreground">
        <li>
          <strong className="block text-foreground">1. Prepare o perfil no Instagram.</strong>
          No Instagram, confira o @. Se abriu em outra conta, use{" "}
          <strong>Mais → Trocar de conta</strong>. O perfil que você vai adicionar precisa ser de
          Criador ou Comercial. Em uma conta pessoal, conclua a configuração profissional antes de
          voltar ao Mousefy.
        </li>
        <li>
          <strong className="block text-foreground">
            2. Libere o perfil no app existente, se necessário.
          </strong>
          Se o app estiver em desenvolvimento e o perfil ainda não tiver acesso, quem administra o
          app abre <strong>Funções do app → Adicionar pessoas → Testador do Instagram</strong> e
          envia o convite para o @. Se o perfil já tem acesso, vá para a etapa 4.
        </li>
        <li>
          <strong className="block text-foreground">3. Aceite o convite no Instagram.</strong>
          Com o mesmo @ ativo, abra{" "}
          <a
            href={INSTAGRAM_TESTER_INVITES_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="font-semibold text-brand-red underline underline-offset-4"
          >
            Apps e sites
          </a>
          . Abra a aba <strong>Convites do testador</strong>, aceite o convite do app da operação e
          volte ao Mousefy.
        </li>
        <li>
          <strong className="block text-foreground">4. Autorize no Mousefy.</strong>
          Clique em <strong>Conectar Instagram</strong> e depois em{" "}
          <strong>Continuar com Instagram</strong>. Escolha o mesmo perfil. Se a Meta mostrar{" "}
          <strong>Selecione os ativos do negócio para compartilhar</strong>, selecione o perfil que
          quer autorizar e confirme.
        </li>
        <li>
          <strong className="block text-foreground">5. Confira em Contas conectadas.</strong>
          Quando aparecer <strong>Conta conectada</strong>, use <strong>Voltar ao Mousefy</strong> e
          confirme que o @ aparece em <strong>Contas conectadas</strong>.
          <a
            href="/tutorial-meta/instagram-conta-conectada.png"
            target="_blank"
            rel="noopener noreferrer"
            className="mt-2 block max-w-lg rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <img
              src="/tutorial-meta/instagram-conta-conectada.png"
              alt="Mousefy confirmando Conta conectada e oferecendo Voltar ao Mousefy"
              loading="lazy"
              className="w-full rounded-lg border border-border"
            />
          </a>
        </li>
      </ol>
    </details>
  );
}
export function InstagramConnectWizard({
  workspaceId,
  appId,
  children,
}: {
  workspaceId: string;
  appId?: string;
  children: ReactNode;
}) {
  const [step, setStepState] = useState<InstagramConnectStep | null>(null);

  useEffect(() => {
    setStepState(readInstagramConnectStep(undefined, workspaceId));
  }, [workspaceId]);

  const setStep = (next: InstagramConnectStep) => {
    setStepState(next);
    writeInstagramConnectStep(undefined, workspaceId, next);
  };

  const externalLinkClass =
    "inline-flex min-h-11 items-center gap-2 rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";
  const continueClass =
    "min-h-11 rounded-lg border border-border px-4 text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

  const rolesUrl = appId
    ? `https://developers.facebook.com/apps/${encodeURIComponent(appId)}/roles/roles/`
    : META_APP_ROLES_URL;
  if (step === null) return <p role="status">Carregando o assistente de conexão…</p>;

  if (step === 0) {
    return (
      <div className="space-y-3 rounded-xl border border-border bg-background/40 p-4 text-sm">
        <p>Prepare o perfil, libere o acesso se necessário e confirme a conexão.</p>
        <div className="flex flex-wrap gap-2">
          <a
            href={INSTAGRAM_PREPARATION_LOGIN_URL}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => setStep(1)}
            className={externalLinkClass}
          >
            Configurar nova conta <ExternalLink aria-hidden className="size-4" />
          </a>
          <button type="button" onClick={() => setStep(1)} className={continueClass}>
            Já tenho um perfil profissional
          </button>
        </div>
        <InstagramAccountTutorial />
      </div>
    );
  }

  return (
    <div className="rounded-xl border border-border bg-background/40 p-4">
      <div className="mb-4 flex items-center justify-between gap-3">
        <p className="text-xs font-semibold text-muted-foreground">Etapa {step} de 4</p>
        <progress
          value={step - 1}
          max={4}
          aria-label="Progresso da configuração"
          className="h-2 w-28 accent-primary"
        />
      </div>
      <ol aria-label="Configuração da conexão" className="mb-5 divide-y divide-border">
        {STEP_TITLES.map((title, index) => {
          const number = index + 1;
          return (
            <li
              key={title}
              aria-current={number === step ? "step" : undefined}
              className={`flex items-center gap-3 py-2 text-sm ${number === step ? "font-semibold text-foreground" : "text-muted-foreground"}`}
            >
              <span
                className={`grid size-7 shrink-0 place-items-center rounded-full border text-xs ${number < step ? "border-emerald-400/30 bg-emerald-400/10 text-emerald-300" : number === step ? "border-primary/40 bg-primary/10" : "border-border"}`}
              >
                {number < step ? (
                  <CheckCircle2 className="size-4" role="img" aria-label="Concluído" />
                ) : (
                  number
                )}
              </span>
              {title}
            </li>
          );
        })}
      </ol>

      {step === 1 && (
        <div className="mt-1 space-y-3 text-sm">
          <h3 className="font-semibold text-foreground">Preparar o perfil no Instagram</h3>
          <p className="text-muted-foreground">
            Entre com o @ que você quer conectar. Se a conta for pessoal, escolha uma categoria e
            conclua a mudança para Criador ou Comercial no Instagram.
          </p>
          <div className="rounded-lg border border-border p-3">
            <p className="font-semibold text-foreground">Abriu em outra conta?</p>
            <p className="mt-1 text-muted-foreground">
              No Instagram, clique em <strong>Mais</strong>, no canto inferior esquerdo, e escolha{" "}
              <strong>Trocar de conta</strong>. Selecione o perfil certo ou clique em{" "}
              <strong>Entrar em uma conta existente</strong> para fazer login com outro @.
            </p>
          </div>
          <p className="text-muted-foreground">
            Antes de continuar, confira se o <strong>Painel profissional</strong> aparece no perfil
            correto. Se ele já aparecer, você pode seguir para o convite.
          </p>
          <div className="flex flex-wrap gap-2">
            <a
              href={INSTAGRAM_PREPARATION_LOGIN_URL}
              target="_blank"
              rel="noopener noreferrer"
              className={externalLinkClass}
            >
              Entrar no Instagram <ExternalLink aria-hidden className="size-4" />
            </a>
            <a
              href={INSTAGRAM_PROFESSIONAL_SETUP_URL}
              target="_blank"
              rel="noopener noreferrer"
              className={externalLinkClass}
            >
              Abrir configuração profissional <ExternalLink aria-hidden className="size-4" />
            </a>
            <button type="button" onClick={() => setStep(2)} className={continueClass}>
              Confirmei o perfil profissional · continuar
            </button>
          </div>
          <p className="text-xs text-muted-foreground">
            Se a aba não abriu ou o Instagram voltou ao início, use os links acima para retomar.
            Se a configuração não aparecer no navegador, finalize no app do Instagram em
            Configurações e atividade → Tipo de conta e ferramentas.
          </p>
        </div>
      )}

      {step === 2 && (
        <div className="mt-1 space-y-3 text-sm">
          <h3 className="font-semibold text-foreground">Configurar acesso</h3>
          <p className="text-muted-foreground">
            Se o aplicativo estiver em desenvolvimento, só quem o administra pode enviar o convite.
            Se você não tiver acesso à configuração, peça ao responsável pela integração para
            convidar o @ que você quer conectar.
          </p>
          <p className="text-muted-foreground">
            Se você administra o aplicativo, abra a configuração, clique em{" "}
            <strong>Adicionar pessoas</strong>, selecione <strong>Testador do Instagram</strong> e
            informe o @. Depois volte para esta aba.
          </p>
          <div className="flex flex-wrap gap-2">
            <a
              href={rolesUrl}
              target="_blank"
              rel="noopener noreferrer"
              className={externalLinkClass}
            >
              Abrir configuração da Meta <ExternalLink aria-hidden className="size-4" />
            </a>
            <button type="button" onClick={() => setStep(3)} className={continueClass}>
              O convite foi enviado · continuar
            </button>
          </div>
          <button
            type="button"
            onClick={() => setStep(4)}
            className="text-xs font-medium text-muted-foreground underline underline-offset-4 hover:text-foreground"
          >
            Este perfil já tem acesso · ir para a conexão
          </button>
          <button
            type="button"
            onClick={() => setStep(1)}
            className="block text-xs font-medium text-muted-foreground underline underline-offset-4 hover:text-foreground"
          >
            Voltar para o login no Instagram
          </button>
        </div>
      )}

      {step === 3 && (
        <div className="mt-1 space-y-3 text-sm">
          <h3 className="font-semibold text-foreground">Aceitar convite no Instagram</h3>
          <p className="text-muted-foreground">
            Use <strong>o mesmo perfil da etapa 1</strong>. Em <strong>Apps e sites</strong> →{" "}
            <strong>Convites do testador</strong>, confira o nome do aplicativo e toque em{" "}
            <strong>Aceitar</strong>. Depois volte para esta aba.
          </p>
          <div className="flex flex-wrap gap-2">
            <a
              href={INSTAGRAM_TESTER_INVITES_URL}
              target="_blank"
              rel="noopener noreferrer"
              className={externalLinkClass}
            >
              Abrir convites do Instagram <ExternalLink aria-hidden className="size-4" />
            </a>
            <button type="button" onClick={() => setStep(4)} className={continueClass}>
              Convite aceito · continuar conexão
            </button>
          </div>
          <button
            type="button"
            onClick={() => setStep(2)}
            className="text-xs font-medium text-muted-foreground underline underline-offset-4 hover:text-foreground"
          >
            Voltar para a configuração da Meta
          </button>
        </div>
      )}

      {step === 4 && (
        <div className="mt-1 space-y-2 text-sm">
          <h3 className="font-semibold text-foreground">Conectar conta</h3>
          <p className="text-muted-foreground">
            Use o mesmo perfil das etapas anteriores. Clique em <strong>Conectar Instagram</strong>,
            escolha <strong>Continuar com Instagram</strong> na janela da Meta, entre na conta
            liberada e confirme o acesso. Se a janela não fechar, use{" "}
            <strong>Voltar ao Mousefy</strong>.
          </p>
          {children}
          <button
            type="button"
            onClick={() => setStep(1)}
            className="mt-2 text-xs font-medium text-muted-foreground underline underline-offset-4 hover:text-foreground"
          >
            Conectar uma conta nova que ainda não foi liberada · refazer configuração
          </button>
        </div>
      )}
      <div className="mt-5">
        <InstagramAccountTutorial />
      </div>
    </div>
  );
}
