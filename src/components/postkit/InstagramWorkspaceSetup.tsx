import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  Check,
  CircleHelp,
  Copy,
  KeyRound,
  RefreshCw,
} from "lucide-react";
import {
  getInstagramWorkspaceApp,
  registerInstagramWorkspaceApp,
} from "@/lib/api/instagram-workspace-app.functions";
import {
  META_APPS_URL,
  META_CREATE_APP_URL,
  META_PERMISSIONS,
  metaGuide,
} from "./instagram-meta-guide";
import { INSTAGRAM_TESTER_INVITES_URL } from "./InstagramConnectWizard";

const LAST_STEP = metaGuide.length - 1;
const CREDENTIALS_STEP = LAST_STEP - 1;
const primary =
  "inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground hover:bg-primary/90 focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60";
const secondary =
  "inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border border-border px-3 py-2 text-sm font-medium hover:bg-secondary focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50";

function GuideLink({ href, label }: { href: string; label: string }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className={secondary}>
      {label} <ArrowUpRight className="size-4 shrink-0" aria-hidden />
    </a>
  );
}

function CopyValue({
  value,
  label,
  confirmation = "Valor copiado.",
}: {
  value: string;
  label: string;
  confirmation?: string;
}) {
  const code = useRef<HTMLElement>(null);
  const [state, setState] = useState<"idle" | "copied" | "manual">("idle");
  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setState("copied");
    } catch {
      const selection = window.getSelection();
      if (selection && code.current) {
        const range = document.createRange();
        range.selectNodeContents(code.current);
        selection.removeAllRanges();
        selection.addRange(range);
      }
      setState("manual");
    }
  }
  return (
    <div className="min-w-0 space-y-2 rounded-lg border border-border bg-card p-3">
      <p className="text-xs font-medium text-muted-foreground">{label}</p>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <code ref={code} className="min-w-0 break-all text-sm">
          {value}
        </code>
        <button
          type="button"
          onClick={() => void copy()}
          aria-label={"Copiar " + label.toLowerCase()}
          className={secondary}
        >
          {state === "copied" ? (
            <Check className="size-4" aria-hidden />
          ) : (
            <Copy className="size-4" aria-hidden />
          )}
          {state === "copied" ? "Copiado" : "Copiar"}
        </button>
      </div>
      <p className="sr-only" role="status">
        {state === "copied" ? confirmation : ""}
      </p>
      {state === "manual" && (
        <p className="text-xs text-muted-foreground" role="status">
          Copie o valor selecionado com Ctrl+C ou ⌘+C. No celular, toque e segure para copiar.
        </p>
      )}
    </div>
  );
}

type GuideProgress = { step: number; completed: number[] };
const blankProgress = (step = 0): GuideProgress => ({ step, completed: [] });

function readGuideProgress(key: string, initial: number): GuideProgress {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(key) ?? "null");
    if (!value || typeof value !== "object" || !("step" in value) || !("completed" in value))
      return blankProgress(initial);
    const { step, completed } = value;
    if (
      typeof step !== "number" ||
      !Number.isInteger(step) ||
      step < 0 ||
      step > LAST_STEP ||
      !Array.isArray(completed)
    )
      return blankProgress(initial);
    return {
      step,
      completed: [
        ...new Set(
          completed.filter(
            (index) => Number.isInteger(index) && index >= 0 && index < CREDENTIALS_STEP,
          ),
        ),
      ],
    };
  } catch {
    return blankProgress(initial);
  }
}

export type WorkspaceAppStatus = Awaited<ReturnType<typeof getInstagramWorkspaceApp>>;
export function InstagramWorkspaceSetup({
  app,
  workspaceId,
  onSaved,
  initialGuideStep,
  onBack,
  onConnect,
  onChoosePlan,
  connectedProfile,
  connectionCheck,
  onVerifyConnection,
}: {
  app: WorkspaceAppStatus;
  workspaceId: string;
  onSaved: () => Promise<void>;
  initialGuideStep?: number;
  onBack: () => void;
  onConnect: () => void;
  onChoosePlan?: () => void;
  connectedProfile?: string;
  connectionCheck: "loading" | "ready" | "error";
  onVerifyConnection: () => void;
}) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const heading = useRef<HTMLHeadingElement>(null);
  const progressKey = "mousefy:meta-guide:v1:" + workspaceId;
  const [progress, setProgress] = useState(() => blankProgress(initialGuideStep));
  const guideStep = progress.step;
  const showGuide = app.mode === "missing" || initialGuideStep !== undefined;
  const guide = metaGuide[guideStep];
  const isOwnApp = app.mode === "own";
  const canConnect = isOwnApp || app.mode === "platform" || app.mode === "legacy";
  const firstSetup = app.mode === "missing";
  const manageAppId = /^\d{1,32}$/.test(app.appId) ? app.appId : "";
  const stepFinished = (index: number) =>
    index === CREDENTIALS_STEP
      ? isOwnApp
      : index === LAST_STEP
        ? connectionCheck === "ready" && !!connectedProfile
        : progress.completed.includes(index);
  const count = metaGuide.filter((_, index) => stepFinished(index)).length;

  useEffect(() => {
    setProgress(readGuideProgress(progressKey, initialGuideStep ?? 0));
  }, [progressKey, initialGuideStep]);

  function move(step: number, complete = false) {
    const next = {
      step,
      completed:
        complete && guideStep < CREDENTIALS_STEP
          ? [...new Set([...progress.completed, guideStep])]
          : progress.completed,
    };
    setProgress(next);
    try {
      localStorage.setItem(progressKey, JSON.stringify(next));
    } catch {
      /* O guia continua nesta sessão. */
    }
    requestAnimationFrame(() => heading.current?.focus());
  }

  function restart() {
    setProgress(blankProgress());
    try {
      localStorage.removeItem(progressKey);
    } catch {
      /* O guia continua nesta sessão. */
    }
    requestAnimationFrame(() => heading.current?.focus());
  }
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (saving || onChoosePlan) return;
    const form = event.currentTarget;
    const fields = new FormData(form);
    const appId = String(fields.get("appId") ?? "").trim();
    const configId = String(fields.get("configId") ?? "").trim();
    const appSecret = String(fields.get("appSecret") ?? "").trim();
    if (
      !/^\d{1,32}$/.test(appId) ||
      !/^\d{1,32}$/.test(configId) ||
      !/^[a-f0-9]{32}$/i.test(appSecret)
    ) {
      setError("Preencha os dois IDs numéricos e o segredo de 32 caracteres do app Meta.");
      return;
    }
    setError("");
    setSaving(true);
    try {
      const { outcome } = await registerInstagramWorkspaceApp({
        data: { workspaceId, appId, configId, appSecret },
      });
      if (outcome === "saved") {
        form.reset();
        await onSaved();
        move(LAST_STEP);
        return;
      }
      setError(
        {
          access: "Peça a um administrador da operação para cadastrar o aplicativo.",
          credentials:
            "A Meta não aceitou o ID e o segredo do app. Confira os dois em Configurações do app.",
          unavailable: "A Meta não respondeu agora. Tente novamente.",
          reserved: "Esse aplicativo já está em uso. Use um app próprio desta operação.",
          locked: "Para trocar o ID do app, desconecte primeiro as contas desta operação.",
          storage: "Não foi possível salvar agora. Tente novamente.",
        }[outcome],
      );
    } catch {
      setError("Não foi possível concluir o cadastro. Confira sua conexão e tente novamente.");
    } finally {
      setSaving(false);
    }
  };

  const credentialForm = (
    <form
      id="instagram-app-credentials"
      aria-label="Cadastro do app Meta"
      method="post"
      className="space-y-4"
      onSubmit={(event) => void submit(event)}
    >
      <div className="grid gap-4 md:grid-cols-2">
        <label className="grid gap-1.5 text-sm font-medium">
          ID do app Meta
          <input
            name="appId"
            aria-describedby="meta-app-id-help"
            required
            inputMode="numeric"
            maxLength={32}
            placeholder="Cole o ID do Aplicativo"
            defaultValue={app.appId}
            className="min-h-11 min-w-0 rounded-md border border-border bg-background px-3"
          />
          <span id="meta-app-id-help" className="text-xs font-normal text-muted-foreground">
            Meta → Configurações do app → Básico → ID do Aplicativo.
          </span>
        </label>
        <label className="grid gap-1.5 text-sm font-medium">
          ID da configuração do Login Unificado
          <input
            name="configId"
            aria-describedby="meta-config-id-help"
            required
            inputMode="numeric"
            maxLength={32}
            placeholder="Cole a Identificação da configuração"
            defaultValue={app.configId}
            className="min-h-11 min-w-0 rounded-md border border-border bg-background px-3"
          />
          <span id="meta-config-id-help" className="text-xs font-normal text-muted-foreground">
            Meta → Login Unificado → Identificação da configuração.
          </span>
        </label>
      </div>
      <label className="grid gap-1.5 text-sm font-medium">
        Segredo do app
        <input
          name="appSecret"
          aria-describedby="meta-app-secret-help"
          type="password"
          placeholder="Cole a chave exibida ao clicar em Mostrar"
          autoComplete="off"
          maxLength={32}
          required
          className="min-h-11 min-w-0 rounded-md border border-border bg-background px-3"
        />
        <span id="meta-app-secret-help" className="text-xs font-normal text-muted-foreground">
          Meta → Configurações do app → Básico → Chave Secreta do Aplicativo → Mostrar.
        </span>
      </label>
      {error && (
        <p
          role="alert"
          className="rounded-lg border border-border bg-secondary p-3 text-sm text-foreground"
        >
          {error}
        </p>
      )}
    </form>
  );
  const saveButton = (
    <button type="submit" form="instagram-app-credentials" disabled={saving} className={primary}>
      {saving ? "Validando com a Meta…" : "Validar e salvar app"}
    </button>
  );

  return (
    <div className="space-y-4">
      <section
        aria-labelledby="instagram-app-setup"
        className="rounded-2xl border border-border bg-card p-4 sm:p-6"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2
            id="instagram-app-setup"
            className="flex items-center gap-2 font-display text-xl font-semibold"
          >
            <KeyRound className="size-5 text-brand-red" aria-hidden />
            {firstSetup ? "Cadastrar app Meta" : "App Meta da operação"}
          </h2>
          <button
            type="button"
            onClick={onBack}
            className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-border px-3 text-sm font-medium hover:bg-secondary"
          >
            <ArrowLeft className="size-4" aria-hidden /> Voltar à visão geral
          </button>
        </div>
        <p className="mt-2 max-w-2xl text-sm text-muted-foreground">
          Cadastre o aplicativo da sua operação para conectar o Instagram e começar a publicar.
        </p>
        {!app.canManage && !onChoosePlan ? (
          <p className="mt-4 text-sm">
            Peça ao responsável pela operação para concluir o cadastro.
          </p>
        ) : showGuide ? (
          <section
            className="mt-5 space-y-4 rounded-xl border border-border bg-background/50 p-4"
            aria-label="Guia de configuração do Meta"
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-sm font-semibold">Seu progresso</p>
                <p className="text-xs text-muted-foreground">
                  {count} de {metaGuide.length} etapas concluídas
                </p>
              </div>
              <button type="button" onClick={restart} className={secondary} disabled={saving}>
                Reiniciar guia
              </button>
            </div>
            <progress
              value={count}
              max={metaGuide.length}
              aria-label="Etapas concluídas do app Meta"
              className="h-2 w-full accent-primary"
            />
            <nav aria-label="Etapas do guia">
              <ol className="grid grid-cols-4 gap-2 sm:grid-cols-2 xl:grid-cols-4">
                {metaGuide.map(({ title, short }, index) => {
                  const active = index === guideStep;
                  const finished = stepFinished(index);
                  return (
                    <li key={title} className="min-w-0">
                      <button
                        type="button"
                        disabled={saving}
                        aria-current={active ? "step" : undefined}
                        aria-label={`Etapa ${index + 1} de ${metaGuide.length} — ${short}${finished ? " — concluída" : ""}`}
                        onClick={() => move(index)}
                        className={`flex min-h-11 w-full items-center justify-center gap-2 rounded-lg border px-2 py-2 text-left text-sm font-medium sm:justify-start sm:px-3 hover:bg-secondary focus-visible:ring-2 focus-visible:ring-ring ${active ? "border-primary bg-primary/10" : "border-border bg-card"}`}
                      >
                        <span className="grid size-6 shrink-0 place-items-center rounded-full border border-border text-xs">
                          {finished ? <Check className="size-4" aria-hidden /> : index + 1}
                        </span>
                        <span className="hidden sm:inline">{short}</span>
                      </button>
                    </li>
                  );
                })}
              </ol>
            </nav>

            <div className="space-y-2 border-t border-border pt-4">
              <p className="text-xs font-semibold text-muted-foreground">
                Etapa {guideStep + 1} de {metaGuide.length}
              </p>
              <h3 ref={heading} tabIndex={-1} className="font-display text-xl font-semibold">
                {guide.title}
              </h3>
              <p className="max-w-3xl text-sm text-muted-foreground">{guide.intro}</p>
            </div>

            <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,0.85fr)]">
              <div className="min-w-0 space-y-4">
                <h4 className="text-sm font-semibold">Faça isso agora</h4>
                <ol className="space-y-3">
                  {guide.instructions.map(([action, detail], index) => (
                    <li className="flex items-start gap-3" key={action}>
                      <span className="grid size-6 shrink-0 place-items-center rounded-full bg-secondary text-xs font-semibold">
                        {index + 1}
                      </span>
                      <div className="min-w-0">
                        <p className="text-sm font-semibold [overflow-wrap:anywhere]">{action}</p>
                        <p className="mt-0.5 text-sm text-muted-foreground [overflow-wrap:anywhere]">
                          {detail}
                        </p>
                      </div>
                    </li>
                  ))}
                </ol>
                {guideStep === 0 && (
                  <div className="flex flex-wrap gap-2">
                    <GuideLink href={META_APPS_URL} label="Abrir developers.facebook.com" />
                    <GuideLink href={META_CREATE_APP_URL} label="Ir direto para Criar app" />
                  </div>
                )}
                {guideStep > 0 && guideStep <= CREDENTIALS_STEP && guideStep !== 4 && (
                  <GuideLink
                    href={
                      guideStep === CREDENTIALS_STEP && manageAppId
                        ? META_APPS_URL + manageAppId + "/settings/basic/"
                        : META_APPS_URL
                    }
                    label={
                      guideStep === CREDENTIALS_STEP && manageAppId
                        ? "Abrir Configurações básicas na Meta"
                        : "Abrir Meus apps na Meta"
                    }
                  />
                )}
                {guideStep === 3 &&
                  META_PERMISSIONS.map(({ value, label }) => (
                    <CopyValue key={value} value={value} label={label} />
                  ))}
                {guideStep === 4 && (
                  <GuideLink href={META_APPS_URL} label="Abrir Meus apps na Meta" />
                )}
                {guideStep === 4 &&
                  (app.callbackUrl ? (
                    <CopyValue
                      value={app.callbackUrl}
                      label="Endereço"
                      confirmation="Endereço copiado."
                    />
                  ) : (
                    <p className="rounded-lg border border-border bg-card p-3 text-sm text-muted-foreground">
                      {onChoosePlan
                        ? "O endereço da sua operação aparece quando o cadastro do app é liberado."
                        : "O endereço ainda não está disponível. Volte à visão geral e reabra o tutorial para tentar carregá-lo."}
                    </p>
                  ))}
                {guideStep === LAST_STEP && (
                  <div className="flex flex-wrap gap-2">
                    <GuideLink
                      href="https://www.instagram.com/accounts/login/"
                      label="Abrir Instagram"
                    />
                    <GuideLink
                      href="https://www.instagram.com/accounts/convert_to_professional_account/"
                      label="Mudar para conta profissional"
                    />
                    <GuideLink
                      href={
                        manageAppId ? META_APPS_URL + manageAppId + "/roles/roles/" : META_APPS_URL
                      }
                      label={
                        manageAppId ? "Abrir Funções do app na Meta" : "Abrir Meus apps na Meta"
                      }
                    />
                    <GuideLink
                      href={INSTAGRAM_TESTER_INVITES_URL}
                      label="Abrir convites no Instagram"
                    />
                  </div>
                )}
              </div>
              <div className="grid min-w-0 gap-4">
                {guide.images.map(([filename, alt, detail, [left, top, width, height]]) => {
                  const src = `/tutorial-meta/meta-${filename}.webp`;
                  return (
                    <figure key={filename} className="min-w-0 space-y-1.5">
                      <a
                        href={src}
                        target="_blank"
                        rel="noreferrer"
                        className="group relative block overflow-hidden rounded-lg border border-border focus-visible:ring-2 focus-visible:ring-ring"
                        aria-label={`Ampliar captura: ${alt}`}
                      >
                        <img src={src} alt={alt} className="block h-auto w-full" />
                        <span
                          aria-hidden
                          className="pointer-events-none absolute rounded-sm border-2 border-red-700 bg-red-500/10 ring-1 ring-white"
                          style={{
                            left: left + "%",
                            top: top + "%",
                            width: width + "%",
                            height: height + "%",
                          }}
                        />
                      </a>
                      <figcaption className="text-xs leading-5 text-muted-foreground">
                        {detail} Clique na imagem para ampliar.
                      </figcaption>
                    </figure>
                  );
                })}
              </div>
            </div>

            {guideStep === CREDENTIALS_STEP && (
              <div className="space-y-4 rounded-xl border border-border bg-card p-4">
                <h4 className="font-semibold">Cole os três valores no Mousefy</h4>
                {onChoosePlan ? (
                  <button type="button" onClick={onChoosePlan} className={primary}>
                    Ver planos
                  </button>
                ) : (
                  <>
                    {credentialForm}
                    {saveButton}
                    {isOwnApp && app.appId && app.configId && (
                      <details className="rounded-lg border border-border bg-background p-3">
                        <summary className="cursor-pointer text-sm font-semibold">
                          Ver IDs já cadastrados
                        </summary>
                        <div className="mt-3 grid gap-2 md:grid-cols-2">
                          <CopyValue value={app.appId} label="ID do app Meta" />
                          <CopyValue value={app.configId} label="ID da configuração" />
                        </div>
                      </details>
                    )}
                  </>
                )}
              </div>
            )}
            {guideStep === LAST_STEP && (
              <div className="space-y-2 rounded-lg border border-border bg-card p-4">
                <h4 className="text-sm font-semibold">Confira o resultado</h4>
                <p className="text-sm" role="status">
                  {isOwnApp
                    ? "App Meta cadastrado nesta operação."
                    : canConnect
                      ? "Esta operação já possui uma configuração de conexão."
                      : "Aguardando o cadastro do app próprio nesta operação."}
                </p>
                {!onChoosePlan && canConnect && (
                  <>
                    <p className="text-sm text-muted-foreground" role="status">
                      {connectionCheck === "loading"
                        ? "Consultando contas conectadas…"
                        : connectionCheck === "error"
                          ? "Não foi possível consultar as contas. Tente verificar novamente."
                          : connectedProfile
                            ? `Perfil @${connectedProfile} conectado nesta operação.`
                            : "Nenhum perfil conectado foi encontrado nesta operação."}
                    </p>
                    <button
                      type="button"
                      onClick={onVerifyConnection}
                      disabled={connectionCheck === "loading"}
                      className={secondary}
                    >
                      <RefreshCw className="size-4" aria-hidden /> Verificar conexão
                    </button>
                  </>
                )}
              </div>
            )}

            <div className="rounded-lg border border-border bg-card p-4">
              <h4 className="flex items-center gap-2 text-sm font-semibold">
                <Check className="size-4" aria-hidden /> Como saber se deu certo
              </h4>
              <p className="mt-1 text-sm text-muted-foreground">{guide.expected}</p>
            </div>
            <details
              key={guide.title + ":why"}
              className="rounded-lg border border-border bg-card p-3"
            >
              <summary className="cursor-pointer text-sm font-semibold">
                Por que preciso fazer isso?
              </summary>
              <p className="mt-2 text-sm text-muted-foreground">{guide.why}</p>
            </details>
            <details
              key={guide.title + ":help"}
              className="rounded-lg border border-border bg-card p-3"
            >
              <summary className="cursor-pointer text-sm font-semibold">
                <CircleHelp aria-hidden className="mr-1 inline size-4" /> Deu algum erro?
              </summary>
              <dl className="mt-3 space-y-3">
                {guide.problems.map(([problem, solution]) => (
                  <div key={problem}>
                    <dt className="text-sm font-semibold">{problem}</dt>
                    <dd className="mt-1 text-sm text-muted-foreground">{solution}</dd>
                  </div>
                ))}
              </dl>
            </details>

            {guideStep < CREDENTIALS_STEP && (
              <p className="text-xs text-muted-foreground">
                Clique em Próximo quando confirmar a etapa na Meta. As primeiras etapas são
                conferidas por você.
              </p>
            )}
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
              <button
                type="button"
                disabled={guideStep === 0 || saving}
                onClick={() => move(guideStep - 1)}
                className={secondary}
              >
                <ArrowLeft className="size-4" aria-hidden /> Voltar
              </button>
              {guideStep < LAST_STEP && (guideStep !== CREDENTIALS_STEP || onChoosePlan) && (
                <button type="button" onClick={() => move(guideStep + 1, true)} className={primary}>
                  Próximo <ArrowRight className="size-4" aria-hidden />
                </button>
              )}
              {guideStep === LAST_STEP && (
                <button
                  type="button"
                  onClick={onChoosePlan ?? (canConnect ? onConnect : () => move(CREDENTIALS_STEP))}
                  className={primary}
                >
                  {onChoosePlan
                    ? "Ver planos"
                    : !canConnect
                      ? "Ir para o cadastro"
                      : connectedProfile
                        ? "Conectar outra conta"
                        : "Conectar a primeira conta"}
                  <ArrowRight className="size-4 shrink-0" aria-hidden />
                </button>
              )}
            </div>
          </section>
        ) : (
          <div className="mt-5 space-y-4 border-t border-border pt-5">
            {credentialForm}
            {saveButton}
          </div>
        )}
      </section>
    </div>
  );
}
