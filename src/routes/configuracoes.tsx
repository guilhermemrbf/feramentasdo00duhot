import { createFileRoute, Link } from "@tanstack/react-router";
import {
  ArrowUpRight,
  Box,
  CreditCard,
  KeyRound,
  LayoutGrid,
  Link2,
  LogOut,
  Mail,
  ShieldCheck,
  User as UserIcon,
} from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import type { User } from "@supabase/supabase-js";
import { AppShell } from "@/components/AppShell";
import { usePlatformAccess } from "@/components/access/PlatformAccessProvider";
import { ReferralCard } from "@/components/settings/ReferralCard";
import {
  SettingsCardHeading,
  SettingsSectionHeading,
} from "@/components/settings/SettingsHeadings";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { supabase } from "@/integrations/supabase/client";
import {
  MOUSEHOT_DASHBOARD_PERIODS,
  readMouseHotSettings,
  type MouseHotDashboardPeriod,
} from "@/lib/mousehot-settings";
import {
  DISCORD_COMMUNITY_LINK,
  SUPPORT_EMAIL,
  SUPPORT_EMAIL_LINK,
  WHATSAPP_NETWORK_LINK,
} from "@/lib/support";
import { mouseHotDashboardName } from "@/lib/mousehot-notice-preferences";
import { signInWithProvider } from "@/lib/social-sign-in";
import "@/components/sales/scalehot.css";
import "./mousehot-settings.css";

export const Route = createFileRoute("/configuracoes")({
  head: () => ({ meta: [{ title: "Configurações | Mousefy" }] }),
  component: SettingsPage,
});

function loginName(user: User) {
  return (
    [user.user_metadata.full_name, user.user_metadata.name, user.user_metadata.given_name]
      .find((value): value is string => typeof value === "string" && value.trim().length > 0)
      ?.trim() ?? ""
  );
}

function SettingsPage() {
  const { status, user } = usePlatformAccess();
  const [loggingOut, setLoggingOut] = useState(false);
  const [logoutError, setLogoutError] = useState(false);
  const dashboard = mouseHotDashboardName(user?.user_metadata);
  const display = user
    ? readMouseHotSettings(user.user_metadata).displayName || loginName(user) || "Minha conta"
    : "Minha conta";
  const access =
    status === "admin"
      ? "Administrador"
      : status === "approved"
        ? "Plano ativo"
        : status === "trial"
          ? "Em teste"
          : "Modo Free";

  useEffect(() => {
    if (!user || window.location.hash !== "#indicacoes") return;
    const frame = requestAnimationFrame(() => {
      document.getElementById("indicacoes")?.scrollIntoView({ block: "start" });
    });
    return () => cancelAnimationFrame(frame);
  }, [user?.id]);

  async function leaveThisDevice() {
    setLoggingOut(true);
    setLogoutError(false);
    try {
      const { error } = await supabase.auth.signOut({ scope: "local" });
      if (error) setLogoutError(true);
    } catch {
      setLogoutError(true);
    } finally {
      setLoggingOut(false);
    }
  }

  return (
    <AppShell>
      <main className="settings-page">
        <header className="settings-intro">
          <div className="settings-identity">
            <span className="settings-avatar" aria-hidden>
              {display.charAt(0).toUpperCase()}
            </span>
            <div className="settings-identity-text">
              <h1>Configurações</h1>
              <strong>{display}</strong>
              {user?.email && <span>{user.email}</span>}
            </div>
            <div className="settings-badges">
              <span>{access}</span>
              <span>
                <Box size={13} aria-hidden /> {dashboard}
              </span>
            </div>
          </div>
          <p>Ajuste sua conta e o dashboard do Mousefy.</p>
        </header>
        <nav className="settings-jump" aria-label="Seções das configurações">
          {user && <a href="#indicacoes">Indique e Ganhe</a>}
          <a href="#conta">Conta e dashboard</a>
          <a href="#plano">Plano</a>
          <a href="#integracoes">Integrações</a>
          <a href="#suporte">Suporte</a>
          <a href="#privacidade">Privacidade</a>
          <Link to="/vendas/notificacoes">Notificações</Link>
        </nav>
        <section id="conta" className="settings-section" aria-labelledby="settings-account">
          <SettingsSectionHeading id="settings-account" title="Conta e dashboard" icon={UserIcon}>
            Seus dados pessoais e as preferências da sua operação.
          </SettingsSectionHeading>
          {user && <AccountForm key={user.id} user={user} />}
          {user?.email &&
            user.email_confirmed_at &&
            user.identities?.some((identity) => identity.provider === "google") && (
              <GooglePasswordForm key={user.id} userId={user.id} email={user.email} />
            )}
        </section>
        <section id="plano" className="settings-section" aria-labelledby="settings-app">
          <SettingsSectionHeading id="settings-app" title="Plano" icon={CreditCard}>
            Acesso atual · {access}
          </SettingsSectionHeading>
          <div className="settings-card settings-fields">
            <Button variant="outline" asChild>
              <Link to="/assinatura">
                Ver planos <ArrowUpRight />
              </Link>
            </Button>
          </div>
        </section>
        {user && <ReferralCard key={user.id} userId={user.id} />}
        <section
          id="integracoes"
          className="settings-section"
          aria-labelledby="settings-connections"
        >
          <SettingsSectionHeading id="settings-connections" title="Integrações" icon={Link2}>
            Gerencie conexões das ferramentas do Mousefy.
          </SettingsSectionHeading>
          <div className="settings-card settings-directories">
            <div>
              <div>
                <h3>Automatic Post</h3>
                <p>Gerencie a publicação automática e as configurações do Instagram.</p>
              </div>
              <Button variant="outline" asChild>
                <Link to="/automacao-instagram" search={{ tab: "config" }}>
                  Abrir Automatic Post <ArrowUpRight />
                </Link>
              </Button>
            </div>
            <div>
              <div>
                <h3>Traqueamento avançado</h3>
                <p>Conecte contas de anúncios e configure webhooks, UTMs e pixels.</p>
              </div>
              <Button variant="outline" asChild>
                <Link to="/vendas/conexoes">
                  Abrir integrações <ArrowUpRight />
                </Link>
              </Button>
            </div>
            <div>
              <div>
                <h3>Gateways</h3>
                <p>Configure o recebimento de vendas dos seus gateways de pagamento.</p>
              </div>
              <Button variant="outline" asChild>
                <Link to="/vendas/integracoes">
                  Abrir Gateways <ArrowUpRight />
                </Link>
              </Button>
            </div>
          </div>
        </section>
        <section id="suporte" className="settings-section" aria-labelledby="settings-support">
          <SettingsSectionHeading id="settings-support" title="Suporte" icon={Mail}>
            Fale com a equipe ou participe das comunidades da Mousefy.
          </SettingsSectionHeading>
          <div className="settings-card settings-directories">
            <div>
              <div>
                <h3>E-mail de suporte</h3>
                <p className="break-all">{SUPPORT_EMAIL}</p>
              </div>
              <Button variant="outline" asChild>
                <a href={SUPPORT_EMAIL_LINK}>
                  Enviar e-mail <Mail />
                </a>
              </Button>
            </div>
            <div>
              <h3>Grupo de network do WhatsApp</h3>
              <Button variant="outline" asChild>
                <a href={WHATSAPP_NETWORK_LINK} target="_blank" rel="noopener noreferrer">
                  Entrar no grupo <ArrowUpRight />
                </a>
              </Button>
            </div>
            <div>
              <h3>Discord</h3>
              <Button variant="outline" asChild>
                <a href={DISCORD_COMMUNITY_LINK} target="_blank" rel="noopener noreferrer">
                  Entrar no Discord <ArrowUpRight />
                </a>
              </Button>
            </div>
          </div>
        </section>
        <section id="privacidade" className="settings-section" aria-labelledby="settings-privacy">
          <SettingsSectionHeading
            id="settings-privacy"
            title="Privacidade e sessão"
            icon={ShieldCheck}
          >
            Consulte seus direitos e gerencie o acesso neste navegador.
          </SettingsSectionHeading>
          <div className="settings-card settings-directories">
            <div>
              <div>
                <h3>Dados da conta</h3>
                <p>Saiba como os dados são usados e como solicitar a exclusão.</p>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button variant="outline" asChild>
                  <Link to="/privacidade">Política de privacidade</Link>
                </Button>
                <Button variant="outline" asChild>
                  <Link to="/exclusao-de-dados">Exclusão de dados</Link>
                </Button>
              </div>
            </div>
            {status === "admin" && (
              <div>
                <div>
                  <h3>Convites de teste</h3>
                  <p>Gere um link individual de teste.</p>
                </div>
                <Button variant="outline" asChild>
                  <Link to="/aprovacoes">
                    Gerar convite <ArrowUpRight />
                  </Link>
                </Button>
              </div>
            )}
            <div>
              <div>
                <h3>Sessão atual</h3>
                <p>Encerre o acesso do Mousefy neste navegador.</p>
              </div>
              <Button
                type="button"
                variant="outline"
                disabled={loggingOut}
                onClick={() => void leaveThisDevice()}
              >
                <LogOut />
                {loggingOut ? "Saindo…" : "Sair deste dispositivo"}
              </Button>
            </div>
          </div>
          {logoutError && (
            <p role="alert" className="text-sm text-destructive">
              Não foi possível encerrar a sessão. Tente novamente.
            </p>
          )}
        </section>
      </main>
    </AppShell>
  );
}

const PASSWORD_MIN_LENGTH = 8;
const PASSWORD_MAX_BYTES = 72;
const GOOGLE_SESSION_MAX_AGE_SECONDS = 15 * 60;

function GooglePasswordForm({ userId, email }: { userId: string; email: string }) {
  const [pending, setPending] = useState<"save" | "google" | null>(null);
  const [feedback, setFeedback] = useState<{
    kind: "saved" | "error" | "reauth";
    message: string;
  } | null>(null);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const form = event.currentTarget;
    const fields = new FormData(form);
    const password = String(fields.get("password") ?? "");
    if (password.trim().length < PASSWORD_MIN_LENGTH) {
      setFeedback({ kind: "error", message: "Use pelo menos 8 caracteres na senha." });
      return;
    }
    if (new TextEncoder().encode(password).length > PASSWORD_MAX_BYTES) {
      setFeedback({
        kind: "error",
        message: "A senha é longa demais. Encurte-a e tente novamente.",
      });
      return;
    }
    if (password !== fields.get("confirmation")) {
      setFeedback({ kind: "error", message: "As senhas precisam ser iguais." });
      return;
    }

    const requestNewGoogleSignIn = () => {
      form.reset();
      setFeedback({
        kind: "reauth",
        message:
          "Entre novamente com a mesma conta do Google e volte a Configurações para definir a senha.",
      });
    };
    const genericError = "Não foi possível salvar a senha. Tente novamente.";
    setPending("save");
    setFeedback(null);
    try {
      const { data, error: claimsError } = await supabase.auth.getClaims();
      if (claimsError && claimsError.status !== undefined && claimsError.status >= 500) {
        setFeedback({ kind: "error", message: genericError });
        return;
      }
      const now = Math.floor(Date.now() / 1000);
      const claims = data?.claims;
      const hasRecentOAuth = claims?.amr?.some((method) => {
        if (typeof method === "string" || method.method !== "oauth") return false;
        const age = now - method.timestamp;
        return age >= 0 && age <= GOOGLE_SESSION_MAX_AGE_SECONDS;
      });
      if (claimsError || claims?.sub !== userId || !hasRecentOAuth) {
        requestNewGoogleSignIn();
        return;
      }

      const { error } = await supabase.auth.updateUser({ password });
      if (error?.code === "reauthentication_needed" || error?.code === "session_not_found") {
        requestNewGoogleSignIn();
        return;
      }
      if (error) {
        const message =
          error.code === "weak_password"
            ? "Escolha uma senha mais forte e tente novamente."
            : error.code === "same_password"
              ? "Escolha uma senha diferente da atual."
              : genericError;
        setFeedback({ kind: "error", message });
        return;
      }
      form.reset();
      setFeedback({
        kind: "saved",
        message: "Senha salva. Você já pode entrar com e-mail e senha.",
      });
    } catch {
      setFeedback({ kind: "error", message: genericError });
    } finally {
      setPending(null);
    }
  }

  async function confirmWithGoogle() {
    if (pending) return;
    setPending("google");
    try {
      await signInWithProvider("google", new URL("/", window.location.origin).href);
    } catch {
      setPending(null);
      setFeedback({ kind: "reauth", message: "Não foi possível abrir o Google. Tente novamente." });
    }
  }

  return (
    <form
      className="settings-card settings-fields"
      onSubmit={save}
      aria-labelledby="settings-password"
    >
      <SettingsCardHeading id="settings-password" title="Senha de acesso" icon={KeyRound}>
        Defina uma senha para entrar também com {email}. Seu acesso pelo Google continua disponível.
      </SettingsCardHeading>
      <input type="hidden" name="username" autoComplete="username" value={email} />
      <div className="settings-columns settings-fields">
        <label>
          Nova senha
          <input
            className="field"
            name="password"
            type="password"
            autoComplete="new-password"
            autoCapitalize="none"
            spellCheck={false}
            required
            minLength={PASSWORD_MIN_LENGTH}
            aria-describedby="settings-password-hint"
            disabled={pending !== null}
          />
        </label>
        <label>
          Confirmar nova senha
          <input
            className="field"
            name="confirmation"
            type="password"
            autoComplete="new-password"
            autoCapitalize="none"
            spellCheck={false}
            required
            minLength={PASSWORD_MIN_LENGTH}
            disabled={pending !== null}
          />
        </label>
      </div>
      <p id="settings-password-hint" className="text-sm text-muted-foreground">
        Use pelo menos 8 caracteres. Para salvar, é preciso ter entrado pelo Google nos últimos 15
        minutos.
      </p>
      <div className="settings-save">
        {feedback && (
          <p role={feedback.kind === "saved" ? "status" : "alert"}>{feedback.message}</p>
        )}
        {feedback?.kind === "reauth" ? (
          <Button
            type="button"
            variant="outline"
            disabled={pending !== null}
            onClick={() => void confirmWithGoogle()}
          >
            {pending === "google" ? "Abrindo o Google…" : "Entrar novamente com Google"}
          </Button>
        ) : (
          <Button type="submit" className="workspace-primary-action" disabled={pending !== null}>
            {pending === "save" ? "Salvando…" : "Salvar senha"}
          </Button>
        )}
      </div>
    </form>
  );
}

function AccountForm({ user }: { user: User }) {
  const existing = readMouseHotSettings(user.user_metadata);
  const [name, setName] = useState(existing.displayName);
  const storedDashboardName = mouseHotDashboardName(user.user_metadata);
  const [dashboard, setDashboard] = useState(storedDashboardName);
  const [period, setPeriod] = useState<MouseHotDashboardPeriod | "">(existing.period ?? "");
  const [shortcuts, setShortcuts] = useState(existing.showToolShortcuts);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<"saved" | "error" | null>(null);
  const providerName = loginName(user);
  const dirty =
    name.trim() !== existing.displayName ||
    (dashboard.trim() || "Mousefy") !== storedDashboardName ||
    period !== (existing.period ?? "") ||
    shortcuts !== existing.showToolShortcuts;

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!dirty || saving) return;
    setSaving(true);
    setFeedback(null);
    try {
      const { error } = await supabase.auth.updateUser({
        data: {
          mousehot_display_name: name.trim(),
          mousehot_dashboard_name: dashboard.trim() || null,
          mousehot_dashboard_period: period || null,
          mousehot_show_tool_shortcuts: shortcuts,
        },
      });
      setFeedback(error ? "error" : "saved");
    } catch {
      setFeedback("error");
    } finally {
      setSaving(false);
    }
  }

  return (
    <form className="settings-columns" onSubmit={save}>
      <section className="settings-card settings-fields" aria-labelledby="settings-profile">
        <SettingsCardHeading id="settings-profile" title="Perfil" icon={UserIcon}>
          Dados básicos da sua conta.
        </SettingsCardHeading>
        <div className="settings-columns settings-fields">
          <label>
            Nome
            <input
              className="field"
              autoComplete="name"
              placeholder={providerName || "Seu nome"}
              maxLength={120}
              value={name}
              onChange={(event) => {
                setName(event.target.value);
                setFeedback(null);
              }}
            />
          </label>
          <label>
            E-mail
            <input
              className="field"
              autoComplete="email"
              type="email"
              readOnly
              value={user.email ?? ""}
            />
          </label>
        </div>
        <div className="settings-inset">
          <strong>Dica</strong>
          <p>
            O e-mail é usado para entrar no Mousefy. Alterações neste formulário atualizam o nome de
            exibição.
          </p>
        </div>
      </section>
      <section className="settings-card settings-fields" aria-labelledby="settings-dashboard">
        <SettingsCardHeading id="settings-dashboard" title="Dashboard atual" icon={LayoutGrid}>
          Nome, período inicial, fuso e moeda da sua operação.
        </SettingsCardHeading>
        <label>
          Nome do dashboard
          <input
            className="field"
            value={dashboard}
            maxLength={80}
            onChange={(event) => {
              setDashboard(event.target.value);
              setFeedback(null);
            }}
          />
        </label>
        <div className="settings-columns settings-fields">
          <label>
            Fuso horário
            <input className="field" readOnly value="America/São Paulo" />
          </label>
          <label>
            Moeda
            <input className="field" readOnly value="BRL — Real" />
          </label>
        </div>
        <label>
          Período inicial
          <select
            className="field"
            value={period}
            onChange={(event) => {
              setPeriod(event.target.value as MouseHotDashboardPeriod | "");
              setFeedback(null);
            }}
          >
            <option value="">Padrão de cada painel</option>
            {MOUSEHOT_DASHBOARD_PERIODS.map(({ key, label }) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <div className="settings-switch">
          <div>
            <label htmlFor="settings-shortcuts">Favoritas e recentes</label>
            <p>Mostra os atalhos no menu de Ferramentas.</p>
          </div>
          <Switch
            id="settings-shortcuts"
            checked={shortcuts}
            onCheckedChange={(checked) => {
              setShortcuts(checked);
              setFeedback(null);
            }}
          />
        </div>
        <div className="settings-save">
          {feedback && (
            <p
              aria-live={feedback === "error" ? "assertive" : "polite"}
              role={feedback === "error" ? "alert" : "status"}
            >
              {feedback === "saved"
                ? "Alterações salvas."
                : "Não foi possível salvar as alterações. Tente novamente."}
            </p>
          )}
          <Button type="submit" className="workspace-primary-action" disabled={!dirty || saving}>
            {saving ? "Salvando…" : "Salvar alterações"}
          </Button>
        </div>
      </section>
    </form>
  );
}
