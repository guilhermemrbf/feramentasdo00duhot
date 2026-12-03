import { useEffect, useState, type ReactNode } from "react";
import { CheckCircle2, ExternalLink, Instagram } from "lucide-react";

// Etapas oficiais da Meta enquanto o app está em desenvolvimento: só contas liberadas como
// testadoras conseguem autorizar. O Mousefy apenas guia; as ações na Meta/Instagram são do usuário.
export const META_APP_ROLES_URL =
  "https://developers.facebook.com/apps/2201393490722211/roles/roles/?business_id=1498873732174939";
export const INSTAGRAM_TESTER_INVITES_URL = "https://www.instagram.com/accounts/manage_access/";
const INSTAGRAM_SIGN_IN_URL = "https://www.instagram.com/accounts/login/?force_authentication=1";
const INSTAGRAM_PROFESSIONAL_SETUP_URL =
  "https://www.instagram.com/accounts/convert_to_professional_account/";

type WizardStep = 0 | 1 | 2 | 3 | 4 | "professional";

const storageKey = (workspaceId: string) => `mousefy:instagram-connect-step:v2:${workspaceId}`;

function readStep(workspaceId: string): WizardStep {
  try {
    const stored = window.localStorage.getItem(storageKey(workspaceId));
    if (stored === "professional") return stored;
    const value = Number(stored);
    return value === 1 || value === 2 || value === 3 || value === 4 ? value : 0;
  } catch {
    return 0;
  }
}

function writeStep(workspaceId: string, step: WizardStep) {
  try {
    window.localStorage.setItem(storageKey(workspaceId), String(step));
  } catch {
    // Sem armazenamento local, o assistente continua funcionando nesta sessão.
  }
}

export function resetInstagramConnectWizard(workspaceId: string, step: 0 | 1 = 0) {
  writeStep(workspaceId, step);
}

const STEP_TITLES = [
  "Entrar no Instagram",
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
          <strong className="block text-foreground">1. Entre no perfil profissional.</strong>
          No Instagram, confira o @. Se abriu em outra conta, use{" "}
          <strong>Mais → Trocar de conta</strong>. O perfil que você vai adicionar precisa ser de
          Criador ou Comercial.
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
  const [step, setStepState] = useState<WizardStep>(0);

  useEffect(() => {
    setStepState(readStep(workspaceId));
  }, [workspaceId]);

  const setStep = (next: WizardStep) => {
    setStepState(next);
    writeStep(workspaceId, next);
  };

  const externalLinkClass =
    "inline-flex min-h-11 items-center gap-2 rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";
  const continueClass =
    "min-h-11 rounded-lg border border-border px-4 text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

  const rolesUrl = appId
    ? `https://developers.facebook.com/apps/${encodeURIComponent(appId)}/roles/roles/`
    : META_APP_ROLES_URL;
  const stepNumber = step === "professional" ? 1 : step;
  if (step === 0) {
    return (
      <div className="space-y-3 rounded-xl border border-border bg-background/40 p-4 text-sm">
        <p>Entre com a conta do Instagram que você quer adicionar à sua operação.</p>
        <a
          href={INSTAGRAM_SIGN_IN_URL}
          target="_blank"
          rel="noopener noreferrer"
          onClick={() => setStep(1)}
          className={externalLinkClass + " min-h-12 w-full justify-center text-base"}
        >
          <Instagram aria-hidden className="size-5" />
          Conectar Instagram
        </a>
        <InstagramAccountTutorial />
      </div>
    );
  }

  return (
    <div className="rounded-xl border border-border bg-background/40 p-4">
      <div className="mb-4 flex items-center justify-between gap-3">
        <p className="text-xs font-semibold text-muted-foreground">Etapa {stepNumber} de 4</p>
        <progress
          value={stepNumber - 1}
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
              aria-current={number === stepNumber ? "step" : undefined}
              className={`flex items-center gap-3 py-2 text-sm ${number === stepNumber ? "font-semibold text-foreground" : "text-muted-foreground"}`}
            >
              <span
                className={`grid size-7 shrink-0 place-items-center rounded-full border text-xs ${number < stepNumber ? "border-emerald-400/30 bg-emerald-400/10 text-emerald-300" : number === stepNumber ? "border-primary/40 bg-primary/10" : "border-border"}`}
              >
                {number < stepNumber ? (
                  <CheckCircle2 className="size-4" role="img" aria-label="Concluído" />
                ) : (
                  number
                )}
              </span>
              {number === 1 && step === "professional" ? "Preparar conta profissional" : title}
            </li>
          );
        })}
      </ol>

      {step === 1 && (
        <div className="mt-1 space-y-3 text-sm">
          <h3 className="font-semibold text-foreground">Entrar no Instagram</h3>
          <p className="text-muted-foreground">
            Escolha um perfil salvo ou clique em <strong>Usar outro perfil</strong> para entrar com
            a conta que quer adicionar. Confira o @ e volte para esta aba.
          </p>
          <div className="rounded-lg border border-border p-3">
            <p className="font-semibold text-foreground">Abriu em outra conta?</p>
            <p className="mt-1 text-muted-foreground">
              Na página inicial do Instagram, clique em <strong>Trocar</strong> ao lado do @.
              Você também pode usar <strong>Mais → Trocar de conta</strong>. Depois escolha{" "}
              <strong>Entrar em uma conta existente</strong> para fazer login com outro @.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <a
              href={INSTAGRAM_SIGN_IN_URL}
              target="_blank"
              rel="noopener noreferrer"
              className={externalLinkClass}
            >
              Entrar no Instagram <ExternalLink aria-hidden className="size-4" />
            </a>
            <button type="button" onClick={() => setStep("professional")} className={continueClass}>
              Já entrei com a conta certa
            </button>
          </div>
        </div>
      )}

      {step === "professional" && (
        <div className="mt-1 space-y-3 text-sm">
          <h3 className="font-semibold text-foreground">Preparar conta profissional</h3>
          <p className="text-muted-foreground">
            Se a conta for pessoal, abra a configuração no mesmo perfil, escolha uma categoria e
            conclua a mudança para Criador ou Comercial. Quando aparecer o <strong>Painel
            profissional</strong> no Instagram, volte para continuar. Se o painel já aparece,
            siga direto para o convite.
          </p>
          <div className="flex flex-wrap gap-2">
            <a
              href={INSTAGRAM_PROFESSIONAL_SETUP_URL}
              target="_blank"
              rel="noopener noreferrer"
              className={externalLinkClass}
            >
              Abrir configuração de conta profissional <ExternalLink aria-hidden className="size-4" />
            </a>
            <button type="button" onClick={() => setStep(2)} className={continueClass}>
              Meu perfil já é profissional · continuar
            </button>
          </div>
          <button
            type="button"
            className="text-xs font-medium text-muted-foreground underline underline-offset-4 hover:text-foreground"
            onClick={() => setStep(1)}
          >
            Voltar para trocar de conta
          </button>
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
            onClick={() => setStep("professional")}
            className="block text-xs font-medium text-muted-foreground underline underline-offset-4 hover:text-foreground"
          >
            Voltar para a preparação da conta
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
            onClick={() => setStep(0)}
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
